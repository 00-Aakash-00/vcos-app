import { cache } from "react";
import type { Profile } from "@/lib/funds/types";
import { createClient } from "@/lib/supabase/server";

// React cache() dedupes these within a single server request.
export const getCurrentUser = cache(async () => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

// Next resolves a Server Action from its action ID against a global manifest,
// not from the URL it was posted to, so the proxy's email gate never sees it.
// Anything that must run only for a verified account authorizes with this.
export const getCurrentVerifiedUser = cache(async () => {
  const user = await getCurrentUser();
  if (user?.app_metadata?.email_otp_verified !== true) return null;
  return user;
});

// The gate every Server Action opens with. Returns null when the caller is a
// verified user, or the message to hand straight back when they are not. Rides
// on the cache()d getCurrentUser, so a second call in the same request is free.
export async function requireVerified(): Promise<string | null> {
  const user = await getCurrentUser();
  if (user?.app_metadata?.email_otp_verified !== true) {
    return "Verify your email address to continue.";
  }
  return null;
}

export const getMyProfile = cache(async (): Promise<Profile | null> => {
  const user = await getCurrentUser();
  if (!user) return null;

  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, email, full_name")
    .eq("id", user.id)
    .maybeSingle();

  if (data) return { id: data.id, email: data.email, fullName: data.full_name };
  // Fall back to the auth record if the profile row hasn't propagated yet.
  return { id: user.id, email: user.email ?? "", fullName: null };
});
