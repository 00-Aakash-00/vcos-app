import type { CSSProperties, ReactElement } from "react";
import { Button, Column, Row, Text } from "react-email";
import { Resend } from "resend";
import type { FundRole } from "@/lib/funds/types";
import { ROLE_LABELS } from "@/lib/funds/types";
import { BODY_INK, BrandEmail, bodyTextStyle, INK, SANS_STACK } from "./brand";

interface InviteEmailOpts {
  to: string;
  token: string;
  fundName: string;
  role: FundRole;
  inviterEmail: string;
}

export function InviteEmail(props: {
  fundName: string;
  inviterEmail: string;
  roleLabel: string;
  link: string;
}): ReactElement {
  return (
    <BrandEmail
      eyebrow="Invitation"
      preview={`${props.inviterEmail} invited you to join ${props.fundName} on VCOS`}
      heading={`You've been invited to ${props.fundName}`}
      footnote={
        <>
          This link expires in 7 days. If the button doesn't work, paste this URL into your browser:
          <br />
          <span style={urlStyle}>{props.link}</span>
        </>
      }
    >
      <Text style={bodyTextStyle}>
        {props.inviterEmail} invited you to join{" "}
        <strong style={strongStyle}>{props.fundName}</strong> on VCOS as a{" "}
        <strong style={strongStyle}>{props.roleLabel}</strong>.
      </Text>
      <Row>
        <Column style={ctaStyle}>
          <Button href={props.link} style={buttonStyle}>
            Accept invitation
          </Button>
        </Column>
      </Row>
    </BrandEmail>
  );
}

// Sends the invitation email via Resend. Failures are logged, not thrown: the
// invite row + copyable link still work even if email delivery fails.
export async function sendInviteEmail(opts: InviteEmailOpts): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) {
    console.warn("[invite] Resend not configured; skipping email delivery");
    return;
  }

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const link = `${siteUrl}/invite/${opts.token}`;
  const roleLabel = ROLE_LABELS[opts.role];
  const resend = new Resend(apiKey);

  try {
    await resend.emails.send({
      from,
      to: opts.to,
      subject: `You've been invited to ${opts.fundName} on VCOS`,
      text: `${opts.inviterEmail} invited you to join ${opts.fundName} on VCOS as a ${roleLabel}.\n\nAccept your invitation:\n${link}\n\nThis link expires in 7 days.`,
      react: (
        <InviteEmail
          fundName={opts.fundName}
          inviterEmail={opts.inviterEmail}
          roleLabel={roleLabel}
          link={link}
        />
      ),
    });
  } catch (err) {
    console.error("[invite] Resend send failed", err);
  }
}

const strongStyle: CSSProperties = { color: INK };

const urlStyle: CSSProperties = { color: BODY_INK, wordBreak: "break-all" };

const ctaStyle: CSSProperties = { paddingTop: "24px" };

const buttonStyle: CSSProperties = {
  backgroundColor: INK,
  color: "#ffffff",
  fontFamily: SANS_STACK,
  fontSize: "14px",
  fontWeight: 500,
  padding: "14px 20px",
  borderRadius: "6px",
  textDecoration: "none",
};
