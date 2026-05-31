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
