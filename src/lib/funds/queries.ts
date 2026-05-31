import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import type { FundMembership, Invitation, MemberWithProfile } from "./types";
import { ROLE_RANK } from "./types";

// All funds the current user belongs to, with their role. The fund_members
// SELECT policy also exposes co-members' rows, so we MUST filter to the current
// user's own rows. Otherwise this returns other members and their roles.
export const getMyFunds = cache(async (): Promise<FundMembership[]> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return [];

  const { data, error } = await supabase
    .from("fund_members")
    .select("role, funds(id, name, created_at, created_by)")
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });

  if (error || !data) return [];

  return data
    .filter(
      (row): row is typeof row & { funds: NonNullable<typeof row.funds> } => row.funds != null,
    )
    .map((row) => ({
      role: row.role,
      fund: {
        id: row.funds.id,
        name: row.funds.name,
        createdAt: row.funds.created_at,
        createdBy: row.funds.created_by,
      },
    }));
});

// Members of a fund joined to their profile (name + email). Visible only to
// fund members via the co-member profiles RLS policy.
export async function getFundMembers(fundId: string): Promise<MemberWithProfile[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("fund_members")
    .select("user_id, role, created_at, profiles(full_name, email)")
    .eq("fund_id", fundId);

  if (error || !data) return [];

  return data
    .map((row) => ({
      userId: row.user_id,
      role: row.role,
      createdAt: row.created_at,
      fullName: row.profiles?.full_name ?? null,
      email: row.profiles?.email ?? "",
    }))
    .sort((a, b) => {
      const byRole = ROLE_RANK[b.role] - ROLE_RANK[a.role];
      if (byRole !== 0) return byRole;
      return (a.fullName ?? a.email).localeCompare(b.fullName ?? b.email);
    });
}

// Pending invitations for a fund (admins only via RLS).
export async function getPendingInvitations(fundId: string): Promise<Invitation[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("fund_invitations")
    .select("id, email, role, token, status, created_at, expires_at")
    .eq("fund_id", fundId)
    .eq("status", "pending")
    .order("created_at", { ascending: false });

  if (error || !data) return [];

  return data.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    token: row.token,
    status: row.status,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  }));
}

export interface InvitationLookup {
  fundId: string;
  fundName: string;
  role: "viewer" | "member" | "admin";
  invitedByName: string | null;
  status: "pending" | "accepted" | "revoked";
  expiresAt: string;
  isValid: boolean;
}

// Safe, no-auth lookup for the invite accept page (calls the get_invitation RPC).
export async function getInvitationByToken(token: string): Promise<InvitationLookup | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_invitation", { p_token: token });
  if (error || !data) return null;
  const row = Array.isArray(data) ? data[0] : data;
  if (!row) return null;
  return {
    fundId: row.fund_id,
    fundName: row.fund_name,
    role: row.role,
    invitedByName: row.invited_by_name,
    status: row.status,
    expiresAt: row.expires_at,
    isValid: row.is_valid,
  };
}
