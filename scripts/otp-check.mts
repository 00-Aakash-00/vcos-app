// Live check of the signup email-OTP gate against the linked project: a code is
// issued and mailed, the happy path verifies and flips the app_metadata claim the
// proxy reads, a consumed code cannot be replayed, wrong guesses are charged, and
// the 5-attempt cap holds under a parallel burst (the case a JS read-modify-write
// counter loses). Creates one throwaway auth user; self-cleaning.
// Run: `pnpm dlx tsx scripts/otp-check.mts`.
import { randomBytes, scrypt } from "node:crypto";
import { readFileSync } from "node:fs";
import { promisify } from "node:util";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { createServiceClient } = await import("../src/lib/supabase/service.ts");
const { issueEmailOtp, verifyEmailOtp } = await import("../src/lib/auth/otp.ts");

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

const scryptAsync = promisify<string, string, number, Buffer>(scrypt);
const db = createServiceClient();
const stamp = Date.now();
// Plus-addressed so a real mailbox receives the one live send without colliding
// with the owner's existing account.
const email = `me+otp-check-${stamp}@aakashharish.com`;

const { data: created, error: createError } = await db.auth.admin.createUser({
  email,
  password: `Probe-${stamp}-pw!`,
  email_confirm: true,
});
if (createError || !created.user)
  throw new Error(`could not create probe user: ${createError?.message}`);
const uid = created.user.id;
console.log(`probe user ${email} (${uid})\n`);

// Seeds a row the same way issueEmailOtp does, so verify can be driven with a
// known code (the real code only ever exists in the email).
async function seedCode(code: string, ttlMs = 10 * 60 * 1000) {
  await db
    .from("email_verifications")
    .update({ consumed_at: new Date().toISOString() })
    .eq("user_id", uid)
    .is("consumed_at", null);
  const salt = randomBytes(16).toString("hex");
  const { error } = await db.from("email_verifications").insert({
    user_id: uid,
    code_hash: (await scryptAsync(code, salt, 32)).toString("hex"),
    salt,
    expires_at: new Date(Date.now() + ttlMs).toISOString(),
  });
  if (error) throw new Error(`seed failed: ${error.message}`);
}

async function clearClaim() {
  await db.auth.admin.updateUserById(uid, { app_metadata: { email_otp_verified: null } });
}

try {
  // --- 1. issue: real insert + real Resend send -------------------------------
  const issued = await issueEmailOtp(uid, email);
  ok_("issueEmailOtp sends and stores a code", issued.ok, JSON.stringify(issued));
  const { count } = await db
    .from("email_verifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", uid);
  ok_("a verification row exists", (count ?? 0) === 1, `count=${count}`);

  // --- 2. the plaintext code is never readable from the row -------------------
  const { data: rowCols } = await db
    .from("email_verifications")
    .select("*")
    .eq("user_id", uid)
    .limit(1)
    .single();
  ok_(
    "row stores no plaintext code",
    !!rowCols && !("code" in rowCols) && typeof rowCols.code_hash === "string",
  );

  // --- 3. cooldown blocks an immediate resend ---------------------------------
  const again = await issueEmailOtp(uid, email);
  ok_(
    "resend inside the cooldown is refused",
    !again.ok && (again.retryAfterSec ?? 0) > 0,
    JSON.stringify(again),
  );

  // --- 4. wrong code is rejected ----------------------------------------------
  await seedCode("111111");
  const wrong = await verifyEmailOtp(uid, "999999");
  ok_(
    "wrong code is rejected",
    !wrong.ok && /not correct/i.test(wrong.error ?? ""),
    JSON.stringify(wrong),
  );

  // --- 5. happy path verifies and flips the claim the proxy reads -------------
  await seedCode("222222");
  const good = await verifyEmailOtp(uid, "222222");
  ok_("correct code verifies", good.ok, JSON.stringify(good));
  const { data: after } = await db.auth.admin.getUserById(uid);
  ok_(
    "app_metadata.email_otp_verified is true",
    after.user?.app_metadata?.email_otp_verified === true,
    JSON.stringify(after.user?.app_metadata),
  );
  const { data: prof } = await db
    .from("profiles")
    .select("email_verified_at")
    .eq("id", uid)
    .single();
  ok_("profiles.email_verified_at is stamped", !!prof?.email_verified_at, JSON.stringify(prof));

  // --- 6. a consumed code cannot be replayed ----------------------------------
  const replay = await verifyEmailOtp(uid, "222222");
  ok_("consumed code cannot be replayed", !replay.ok, JSON.stringify(replay));

  // --- 7. expired code is refused ---------------------------------------------
  await clearClaim();
  await seedCode("333333", -1000);
  const expired = await verifyEmailOtp(uid, "333333");
  ok_(
    "expired code is refused",
    !expired.ok && /expired/i.test(expired.error ?? ""),
    JSON.stringify(expired),
  );

  // --- 8. sequential attempt cap ----------------------------------------------
  await seedCode("444444");
  const seq: string[] = [];
  for (let i = 0; i < 7; i++) seq.push((await verifyEmailOtp(uid, "000000")).error ?? "ok");
  const cappedAt = seq.findIndex((e) => /too many/i.test(e));
  ok_(
    "sequential guesses hit the cap at 5",
    cappedAt === 5,
    `capped at index ${cappedAt}: ${JSON.stringify(seq)}`,
  );

  // --- 9. THE RACE: parallel burst must not share one attempt ------------------
  // A JS read-modify-write counter lets N parallel guesses all write attempts=1,
  // so the cap costs one attempt for the whole burst. The Postgres-side increment
  // must charge every one of them.
  await seedCode("555555");
  const burst = await Promise.all(Array.from({ length: 25 }, () => verifyEmailOtp(uid, "000000")));
  const refused = burst.filter((r) => /too many/i.test(r.error ?? "")).length;
  const charged = burst.length - refused;
  const { data: raceRow } = await db
    .from("email_verifications")
    .select("attempts")
    .eq("user_id", uid)
    .is("consumed_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .single();
  ok_(
    "parallel burst charges every guess (attempts capped at 5)",
    raceRow?.attempts === 5,
    `attempts=${raceRow?.attempts} (expected 5; a lost-update counter leaves 1)`,
  );
  ok_(
    "parallel burst is mostly refused by the cap",
    refused >= 20,
    `charged=${charged} refused=${refused} of 25`,
  );
  const afterBurst = await verifyEmailOtp(uid, "555555");
  ok_(
    "correct code is dead once the cap is spent",
    !afterBurst.ok && /too many/i.test(afterBurst.error ?? ""),
    JSON.stringify(afterBurst),
  );
} finally {
  await db.auth.admin.deleteUser(uid);
  const { count: leftovers } = await db
    .from("email_verifications")
    .select("id", { count: "exact", head: true })
    .eq("user_id", uid);
  ok_(
    "probe user and its codes are cleaned up",
    (leftovers ?? 0) === 0,
    `leftover rows=${leftovers}`,
  );
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
