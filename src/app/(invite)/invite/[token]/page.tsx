import type { Metadata } from "next";
import Link from "next/link";
import { AcceptInvite } from "@/components/invite/accept-invite";
import { InviteFrame } from "@/components/invite/invite-frame";
import { getCurrentUser } from "@/lib/auth/queries";
import { monoFont, serifFont } from "@/lib/brand-styles";
import { getInvitationByToken } from "@/lib/funds/queries";
import { ROLE_LABELS } from "@/lib/funds/types";

export const metadata: Metadata = {
  title: "Invitation",
  description: "Accept your invitation to a VCOS fund.",
};

// Public one-off accept page: a blocking navigation is fine (instant nav isn't
// meaningful here), so opt out of the instant-navigation requirement.
export const instant = false;

const PRIMARY_LINK =
  "inline-flex h-11 w-full items-center justify-center gap-2 rounded-md bg-black px-5 text-sm font-medium text-white transition-colors hover:bg-gray-800";
const SECONDARY_LINK =
  "inline-flex h-11 w-full items-center justify-center gap-2 rounded-md border border-black/15 bg-transparent px-5 text-sm font-medium text-black transition-colors hover:bg-black/5";

function Invalid({ title, body }: { title: string; body: string }) {
  return (
    <InviteFrame>
      <h1 className="text-2xl font-medium tracking-tight text-black">{title}</h1>
      <p className="mt-2 text-sm leading-snug text-black/55">{body}</p>
      <Link href="/" className={`mt-7 ${SECONDARY_LINK}`}>
        Go to VCOS
      </Link>
    </InviteFrame>
  );
}

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [invitation, user] = await Promise.all([getInvitationByToken(token), getCurrentUser()]);

  if (!invitation) {
    return (
      <Invalid
        title="Invitation not found"
        body="This invite link is invalid or no longer exists. Ask an admin to send a new one."
      />
    );
  }
  if (invitation.status === "accepted") {
    return (
      <Invalid
        title="Already accepted"
        body="This invitation has already been used. Sign in to reach the fund."
      />
    );
  }
  if (invitation.status === "revoked") {
    return (
      <Invalid
        title="Invitation revoked"
        body="This invitation was revoked by an admin. Ask for a new one to join."
      />
    );
  }
  if (!invitation.isValid) {
    return (
      <Invalid
        title="Invitation expired"
        body="This invite link has expired. Ask an admin to send a fresh invitation."
      />
    );
  }

  const redirectBack = `/invite/${token}`;

  return (
    <InviteFrame>
      <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
        You've been invited
      </span>
      <h1 className="mt-3 text-3xl font-medium tracking-tight text-black md:text-4xl">
        Join{" "}
        <span className="font-semibold italic" style={serifFont}>
          {invitation.fundName}
        </span>
      </h1>
      <p className="mt-3 text-sm leading-snug text-black/60">
        {invitation.invitedByName ? `${invitation.invitedByName} invited you` : "You're invited"} to
        join as a <span className="font-medium text-black">{ROLE_LABELS[invitation.role]}</span>.
      </p>

      <div className="mt-7">
        {user ? (
          <AcceptInvite token={token} fundName={invitation.fundName} />
        ) : (
          <div className="flex flex-col gap-3">
            <Link
              href={`/signup?redirect=${encodeURIComponent(redirectBack)}`}
              className={PRIMARY_LINK}
            >
              Create an account to join
            </Link>
            <Link
              href={`/login?redirect=${encodeURIComponent(redirectBack)}`}
              className={SECONDARY_LINK}
            >
              I already have an account
            </Link>
          </div>
        )}
      </div>
    </InviteFrame>
  );
}
