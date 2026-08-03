"use server";

import { revalidatePath } from "next/cache";
import { requireVerified } from "@/lib/auth/queries";
import { sendInviteEmail } from "@/lib/email/invite";
import { createClient } from "@/lib/supabase/server";
import { validateEmail, validateName, validatePassword } from "@/lib/validation";
import { clearActiveFundCookie, getActiveFundId, setActiveFundCookie } from "./context";
import type { ActionResult, FundRole } from "./types";

const ROLES: FundRole[] = ["viewer", "member", "admin"];

// Surface the last-admin guard message; otherwise fall back.
function friendlyDbError(message: string | undefined, fallback: string): string {
  if (message && /last admin/i.test(message)) {
    return "This is the fund's only admin. Make another member an admin first.";
  }
  return fallback;
}

export async function createFund(name: string): Promise<ActionResult<{ fundId: string }>> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const n = validateName(name, "Fund name");
  if (!n.ok) return { ok: false, error: n.error };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_fund", { p_name: n.value });
  if (error || !data) return { ok: false, error: error?.message ?? "Could not create the fund." };

  await setActiveFundCookie(data.id);
  revalidatePath("/", "layout");
  return { ok: true, data: { fundId: data.id } };
}

export async function switchFund(fundId: string | null): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  if (fundId) await setActiveFundCookie(fundId);
  else await clearActiveFundCookie();
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function renameFund(fundId: string, name: string): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const n = validateName(name, "Fund name");
  if (!n.ok) return { ok: false, error: n.error };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("funds")
    .update({ name: n.value })
    .eq("id", fundId)
    .select("id");
  if (error) return { ok: false, error: "Could not rename the fund." };
  if (!data?.length) return { ok: false, error: "You do not have permission to rename this fund." };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function updateProfile(fullName: string): Promise<ActionResult> {
  const n = validateName(fullName, "Display name");
  if (!n.ok) return { ok: false, error: n.error };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You are not signed in." };
  // Server Actions resolve by action ID, not by URL, so the proxy's email gate
  // never runs for them. Every entry point re-checks the claim itself.
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  const { error } = await supabase
    .from("profiles")
    .update({ full_name: n.value })
    .eq("id", user.id);
  if (error) return { ok: false, error: "Could not update your profile." };

  revalidatePath("/", "layout");
  return { ok: true };
}

export async function changePassword(newPassword: string): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const p = validatePassword(newPassword);
  if (!p.ok) return { ok: false, error: p.error };

  const supabase = await createClient();
  const { error } = await supabase.auth.updateUser({ password: p.value });
  if (error) return { ok: false, error: error.message };

  return { ok: true };
}

export async function inviteMember(
  fundId: string,
  email: string,
  role: FundRole,
): Promise<ActionResult> {
  const e = validateEmail(email);
  if (!e.ok) return { ok: false, error: e.error };
  if (!ROLES.includes(role)) return { ok: false, error: "Invalid role." };

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You are not signed in." };
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  if (e.value === (user.email ?? "").toLowerCase()) {
    return { ok: false, error: "You can't invite yourself." };
  }

  const { data, error } = await supabase
    .from("fund_invitations")
    .insert({ fund_id: fundId, email: e.value, role, invited_by: user.id })
    .select("token")
    .single();

  if (error) {
    if (error.code === "23505") {
      return { ok: false, error: "That email already has a pending invitation." };
    }
    if (error.code === "42501") {
      return { ok: false, error: "Only admins can invite members." };
    }
    return { ok: false, error: "Could not create the invitation." };
  }

  const { data: fund } = await supabase.from("funds").select("name").eq("id", fundId).single();
  await sendInviteEmail({
    to: e.value,
    token: data.token,
    fundName: fund?.name ?? "a fund",
    role,
    inviterEmail: user.email ?? "",
  });

  revalidatePath("/settings");
  return { ok: true };
}

export async function revokeInvitation(invitationId: string): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("fund_invitations")
    .update({ status: "revoked" })
    .eq("id", invitationId)
    .select("id");
  if (error || !data?.length) return { ok: false, error: "Could not revoke the invitation." };

  revalidatePath("/settings");
  return { ok: true };
}

export async function acceptInvitation(token: string): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_invitation", { p_token: token });
  if (error) return { ok: false, error: error.message };

  if (data?.fund_id) await setActiveFundCookie(data.fund_id);
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function changeMemberRole(
  fundId: string,
  userId: string,
  role: FundRole,
): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };
  if (!ROLES.includes(role)) return { ok: false, error: "Invalid role." };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("fund_members")
    .update({ role })
    .eq("fund_id", fundId)
    .eq("user_id", userId)
    .select("user_id");

  if (error)
    return { ok: false, error: friendlyDbError(error.message, "Could not change the role.") };
  if (!data?.length) return { ok: false, error: "You do not have permission to change roles." };

  revalidatePath("/settings");
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function removeMember(fundId: string, userId: string): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("fund_members")
    .delete()
    .eq("fund_id", fundId)
    .eq("user_id", userId)
    .select("user_id");

  if (error)
    return { ok: false, error: friendlyDbError(error.message, "Could not remove the member.") };
  if (!data?.length) return { ok: false, error: "You do not have permission to remove members." };

  revalidatePath("/settings");
  return { ok: true };
}

export async function leaveFund(fundId: string): Promise<ActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, error: "You are not signed in." };
  if (user.app_metadata?.email_otp_verified !== true) {
    return { ok: false, error: "Verify your email address to continue." };
  }

  const { data, error } = await supabase
    .from("fund_members")
    .delete()
    .eq("fund_id", fundId)
    .eq("user_id", user.id)
    .select("user_id");

  if (error)
    return { ok: false, error: friendlyDbError(error.message, "Could not leave the fund.") };
  if (!data?.length) return { ok: false, error: "Could not leave the fund." };

  if ((await getActiveFundId()) === fundId) await clearActiveFundCookie();
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function deleteFund(fundId: string): Promise<ActionResult> {
  const denied = await requireVerified();
  if (denied) return { ok: false, error: denied };

  const supabase = await createClient();
  const { data, error } = await supabase.from("funds").delete().eq("id", fundId).select("id");
  if (error) return { ok: false, error: "Could not delete the fund." };
  if (!data?.length) return { ok: false, error: "You do not have permission to delete this fund." };

  if ((await getActiveFundId()) === fundId) await clearActiveFundCookie();
  revalidatePath("/", "layout");
  return { ok: true };
}
