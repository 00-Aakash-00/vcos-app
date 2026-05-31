// Domain types for the funds (organizations) layer. These wrap the generated
// row shapes into app-friendly objects used by queries, actions, and UI.

export type FundRole = "viewer" | "member" | "admin";

export type InvitationStatus = "pending" | "accepted" | "revoked";

export interface Fund {
  id: string;
  name: string;
  createdAt: string;
  createdBy: string;
}

export interface FundMembership {
  fund: Fund;
  role: FundRole;
}

export interface MemberWithProfile {
  userId: string;
  fullName: string | null;
  email: string;
  role: FundRole;
  createdAt: string;
}

export interface Invitation {
  id: string;
  email: string;
  role: FundRole;
  token: string;
  status: InvitationStatus;
  createdAt: string;
  expiresAt: string;
}

export interface Profile {
  id: string;
  email: string;
  fullName: string | null;
}

// The active workspace context: either the user's personal space or a fund.
export type ActiveContext = { kind: "personal" } | { kind: "fund"; fund: Fund; role: FundRole };

// Returned by server actions to client forms for inline success/error display.
export type ActionResult<T = undefined> = { ok: true; data?: T } | { ok: false; error: string };

// Role ordering for UI gating (DB enforces the real rules).
export const ROLE_RANK: Record<FundRole, number> = { viewer: 0, member: 1, admin: 2 };

export function roleAtLeast(role: FundRole, min: FundRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[min];
}

export const ROLE_LABELS: Record<FundRole, string> = {
  viewer: "Viewer",
  member: "Member",
  admin: "Admin",
};

export const ROLE_DESCRIPTIONS: Record<FundRole, string> = {
  viewer: "Read-only access to fund data.",
  member: "Can view and work on fund data.",
  admin: "Full control: manage members, invites, and settings.",
};
