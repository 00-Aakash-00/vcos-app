import { cookies } from "next/headers";
import { getMyFunds } from "./queries";
import type { ActiveContext, FundMembership } from "./types";

// The active workspace is stored in an httpOnly cookie read only on the server.
// The client never reads it; the resolved context is passed down from the layout.
export const ACTIVE_FUND_COOKIE = "vcos_active_fund";

const ONE_YEAR = 60 * 60 * 24 * 365;

// Resolve the active context from the cookie + the caller's memberships.
// Returns memberships too so the dashboard layout does not fetch them twice.
// A cookie pointing at a fund the user no longer belongs to silently falls
// back to Personal (never throws, never redirects). We do NOT rewrite the
// cookie here because Next forbids cookie writes during a render.
export async function getActiveContext(): Promise<{
  context: ActiveContext;
  memberships: FundMembership[];
}> {
  const memberships = await getMyFunds();
  const cookieStore = await cookies();
  const activeId = cookieStore.get(ACTIVE_FUND_COOKIE)?.value;

  if (!activeId) return { context: { kind: "personal" }, memberships };

  const match = memberships.find((m) => m.fund.id === activeId);
  if (!match) return { context: { kind: "personal" }, memberships };

  return { context: { kind: "fund", fund: match.fund, role: match.role }, memberships };
}

// Action-only helpers (cookies cannot be written during a render).
export async function setActiveFundCookie(fundId: string) {
  const cookieStore = await cookies();
  cookieStore.set(ACTIVE_FUND_COOKIE, fundId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ONE_YEAR,
  });
}

export async function clearActiveFundCookie() {
  const cookieStore = await cookies();
  cookieStore.delete({ name: ACTIVE_FUND_COOKIE, path: "/" });
}

export async function getActiveFundId(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get(ACTIVE_FUND_COOKIE)?.value ?? null;
}
