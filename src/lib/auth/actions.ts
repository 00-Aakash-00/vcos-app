"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clearActiveFundCookie } from "@/lib/funds/context";
import type { ActionResult } from "@/lib/funds/types";
import { createClient } from "@/lib/supabase/server";
import { validateEmail, validateName, validatePassword } from "@/lib/validation";
import { issueEmailOtp, verifyEmailOtp } from "./otp";

// Only permit internal, single-leading-slash redirect targets.
function sanitizeRedirect(input: FormDataEntryValue | null): string {
  const value = String(input ?? "");
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  return "/";
}

// Send them to the verify screen but keep where they were headed, so the code
// they type still lands them on the invite / page they started from.
function verifyEmailPath(target: string): string {
  return target === "/" ? "/verify-email" : `/verify-email?redirect=${encodeURIComponent(target)}`;
}

export async function login(_prev: ActionResult | null, formData: FormData): Promise<ActionResult> {
  const email = validateEmail(formData.get("email"));
  if (!email.ok) return { ok: false, error: email.error };
  const password = String(formData.get("password") ?? "");
  if (!password) return { ok: false, error: "Password is required." };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({
    email: email.value,
    password,
  });
  if (error) return { ok: false, error: "Incorrect email or password." };

  revalidatePath("/", "layout");
  redirect(sanitizeRedirect(formData.get("redirect")));
}

export async function signup(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const name = validateName(formData.get("name"), "Name");
  if (!name.ok) return { ok: false, error: name.error };
  const email = validateEmail(formData.get("email"));
  if (!email.ok) return { ok: false, error: email.error };
  const password = validatePassword(formData.get("password"));
  if (!password.ok) return { ok: false, error: password.error };

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: email.value,
    password: password.value,
    options: { data: { full_name: name.value } },
  });
  if (error) {
    if (/registered|exists/i.test(error.message)) {
      return { ok: false, error: "An account with that email already exists." };
    }
    return { ok: false, error: error.message };
  }

  // A failed send must not strand the account. The verify screen can resend.
  if (data.user) {
    const issued = await issueEmailOtp(data.user.id, email.value);
    if (!issued.ok) console.error("[signup] could not issue verification code", issued.error);
  }

  revalidatePath("/", "layout");
  redirect(verifyEmailPath(sanitizeRedirect(formData.get("redirect"))));
}

export async function verifyEmail(
  _prev: ActionResult | null,
  formData: FormData,
): Promise<ActionResult> {
  const code = String(formData.get("code") ?? "").trim();
  if (!/^\d{6}$/.test(code)) {
    return { ok: false, error: "Enter the 6-digit code from your email." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const result = await verifyEmailOtp(user.id, code);
  if (!result.ok) return { ok: false, error: result.error ?? "That code is not correct." };

  // verifyEmailOtp set the claim on the auth user. Mint a fresh access token so
  // the session cookies carry it too, for anything reading it off the JWT.
  await supabase.auth.refreshSession();

  revalidatePath("/", "layout");
  redirect(sanitizeRedirect(formData.get("redirect")));
}

export async function resendVerificationCode(
  _prev: ActionResult | null,
  _formData: FormData,
): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user?.email) redirect("/login");
  // Nothing to prove: minting a code for a verified account would only burn
  // their rate limit and mail them a code no screen asks for.
  if (user.app_metadata?.email_otp_verified === true) {
    return { ok: false, error: "Your email address is already verified." };
  }

  const result = await issueEmailOtp(user.id, user.email);
  if (!result.ok) return { ok: false, error: result.error ?? "We could not send a code." };

  return { ok: true };
}

export async function signout(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  await clearActiveFundCookie();
  revalidatePath("/", "layout");
  redirect("/login");
}
