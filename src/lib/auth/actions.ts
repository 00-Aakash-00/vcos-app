"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { clearActiveFundCookie } from "@/lib/funds/context";
import type { ActionResult } from "@/lib/funds/types";
import { createClient } from "@/lib/supabase/server";
import { validateEmail, validateName, validatePassword } from "@/lib/validation";

// Only permit internal, single-leading-slash redirect targets.
function sanitizeRedirect(input: FormDataEntryValue | null): string {
  const value = String(input ?? "");
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  return "/";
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
  const { error } = await supabase.auth.signUp({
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

  revalidatePath("/", "layout");
  redirect(sanitizeRedirect(formData.get("redirect")));
}

export async function signout(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  await clearActiveFundCookie();
  revalidatePath("/", "layout");
  redirect("/login");
}
