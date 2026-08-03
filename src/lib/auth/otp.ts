// Email verification codes. Issue mails a 6-digit code and stores only its
// scrypt hash; verify re-hashes what the user typed and compares in constant
// time. Everything here runs through the SERVICE client on purpose: the person
// being challenged is the signed-in user, so their own session must never be
// able to read the row that proves the answer (email_verifications has RLS on
// and no policies at all).

import { randomBytes, randomInt, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import { sendVerificationEmail } from "@/lib/email/verification";
import { createServiceClient } from "@/lib/supabase/service";

const CODE_TTL_MINUTES = 10;
const RESEND_COOLDOWN_SEC = 60;
const MAX_CODES_PER_HOUR = 5;
const MAX_ATTEMPTS = 5;

export interface OtpResult {
  ok: boolean;
  error?: string;
  retryAfterSec?: number;
}

const scryptAsync = promisify<string, string, number, Buffer>(scrypt);

// Hashing is defence in depth on a leaked table, nothing more: the row expires
// in 10 minutes, so the hash only has to outlast that window. Node's async
// scrypt runs on the libuv threadpool, so it never blocks the request loop.
// Node's default cost parameters, with a per-row random salt.
function hashCode(code: string, salt: string): Promise<Buffer> {
  return scryptAsync(code, salt, 32);
}

export async function issueEmailOtp(userId: string, email: string): Promise<OtpResult> {
  const supabase = createServiceClient();
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();

  // One read covers both limits: the cooldown only cares about codes younger
  // than a minute, so nothing older than an hour can matter to either check.
  const { data: recent, error: recentError } = await supabase
    .from("email_verifications")
    .select("created_at")
    .eq("user_id", userId)
    .gte("created_at", hourAgo)
    .order("created_at", { ascending: false });
  if (recentError) {
    console.error("[otp] failed to read recent codes", recentError);
    return { ok: false, error: "We could not send a code. Try again." };
  }

  // The cooldown is about how recently we last MAILED a code, so it measures
  // against the newest row whatever its state. Consuming a code must not hand
  // out a fresh sending slot.
  const newest = recent?.[0];
  if (newest) {
    const elapsedSec = (Date.now() - new Date(newest.created_at).getTime()) / 1000;
    if (elapsedSec < RESEND_COOLDOWN_SEC) {
      const retryAfterSec = Math.ceil(RESEND_COOLDOWN_SEC - elapsedSec);
      return {
        ok: false,
        error: `We just sent a code. You can ask for another in ${retryAfterSec} seconds.`,
        retryAfterSec,
      };
    }
  }

  if ((recent?.length ?? 0) >= MAX_CODES_PER_HOUR) {
    return { ok: false, error: "Too many codes requested. Try again later." };
  }

  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  const salt = randomBytes(16).toString("hex");

  // Verify only ever honours the newest row, so retire the outstanding ones
  // first. Otherwise a superseded code sits live in the table, and typing it
  // reads as "not correct" while burning an attempt against the new code.
  const { error: supersedeError } = await supabase
    .from("email_verifications")
    .update({ consumed_at: new Date().toISOString() })
    .eq("user_id", userId)
    .is("consumed_at", null);
  if (supersedeError) {
    console.error("[otp] failed to retire prior codes", supersedeError);
    return { ok: false, error: "We could not send a code. Try again." };
  }

  const { error: insertError } = await supabase.from("email_verifications").insert({
    user_id: userId,
    code_hash: (await hashCode(code, salt)).toString("hex"),
    salt,
    expires_at: new Date(Date.now() + CODE_TTL_MINUTES * 60 * 1000).toISOString(),
  });
  if (insertError) {
    console.error("[otp] failed to store code", insertError);
    return { ok: false, error: "We could not send a code. Try again." };
  }

  try {
    await sendVerificationEmail({ to: email, code, expiresMinutes: CODE_TTL_MINUTES });
  } catch (err) {
    console.error("[otp] failed to send verification email", err);
    return { ok: false, error: "We could not send a code. Try again." };
  }

  return { ok: true };
}

export async function verifyEmailOtp(userId: string, code: string): Promise<OtpResult> {
  const supabase = createServiceClient();

  const { data: row, error: readError } = await supabase
    .from("email_verifications")
    .select("id, code_hash, salt, expires_at")
    .eq("user_id", userId)
    .is("consumed_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (readError) {
    console.error("[otp] failed to read code", readError);
    return { ok: false, error: "We could not check that code. Try again." };
  }
  if (!row || new Date(row.expires_at).getTime() < Date.now()) {
    return { ok: false, error: "That code has expired. Request a new one." };
  }

  // Charge the attempt before comparing, so a guess costs the guesser whatever
  // happens next. The increment AND the cap live in one UPDATE inside Postgres
  // (charge_verification_attempt), so the count is read and written under the
  // row lock: parallel guesses cannot all read the same count and slip past a
  // check computed in JS. No count back means the cap is spent (or the row was
  // consumed or expired underneath us). An rpc error fails closed.
  const { data: charged, error: chargeError } = await supabase.rpc("charge_verification_attempt", {
    p_id: row.id,
    p_max: MAX_ATTEMPTS,
  });
  if (chargeError) {
    console.error("[otp] failed to charge attempt", chargeError);
    return { ok: false, error: "We could not check that code. Try again." };
  }
  if (charged == null) {
    return { ok: false, error: "Too many incorrect attempts. Request a new code." };
  }

  const supplied = await hashCode(code.trim(), row.salt);
  const expected = Buffer.from(row.code_hash, "hex");
  // timingSafeEqual throws on differing lengths, so check that first.
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return { ok: false, error: "That code is not correct." };
  }

  // The claim goes first because it is the only thing the gate reads. Writing
  // it last could spend the code and stamp the profile on an account the gate
  // still turns away. Every write below is checked: on failure the code stays
  // live, so the caller can simply try again.
  const { error: claimError } = await supabase.auth.admin.updateUserById(userId, {
    app_metadata: { email_otp_verified: true },
  });
  if (claimError) {
    console.error("[otp] failed to set app_metadata", claimError);
    return { ok: false, error: "We could not confirm your email. Try again." };
  }

  const now = new Date().toISOString();
  const { error: consumeError } = await supabase
    .from("email_verifications")
    .update({ consumed_at: now })
    .eq("id", row.id);
  if (consumeError) {
    console.error("[otp] failed to mark the code consumed", consumeError);
    return { ok: false, error: "We could not confirm your email. Try again." };
  }

  const { error: stampError } = await supabase
    .from("profiles")
    .update({ email_verified_at: now })
    .eq("id", userId);
  if (stampError) {
    console.error("[otp] failed to stamp email_verified_at", stampError);
    return { ok: false, error: "We could not confirm your email. Try again." };
  }

  return { ok: true };
}
