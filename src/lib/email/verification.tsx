import type { CSSProperties, ReactElement } from "react";
import { Text } from "react-email";
import { Resend } from "resend";
import { BrandEmail, bodyTextStyle, DASHED, INK, MONO_STACK, SURFACE } from "./brand";

interface VerificationEmailOpts {
  to: string;
  code: string;
  expiresMinutes: number;
}

export function VerificationEmail(props: { code: string; expiresMinutes: number }): ReactElement {
  return (
    <BrandEmail
      eyebrow="Verification"
      preview={`Your VCOS verification code is ${props.code}`}
      heading="Confirm your email"
      footnote={`This code expires in ${props.expiresMinutes} minutes. If you didn't request it, ignore this email.`}
    >
      <Text style={bodyTextStyle}>Enter this code in VCOS to confirm your email address.</Text>
      <Text style={codeStyle}>{props.code}</Text>
    </BrandEmail>
  );
}

// Sends the verification code via Resend. Unlike the invite, delivery failures
// throw: without the code the caller has no way to finish verifying.
export async function sendVerificationEmail(opts: VerificationEmailOpts): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) {
    console.error("[verification] Resend is not configured; cannot send the code");
    throw new Error("Resend is not configured");
  }

  const resend = new Resend(apiKey);

  try {
    const { error } = await resend.emails.send({
      from,
      to: opts.to,
      subject: "Your VCOS verification code",
      text: `Your VCOS verification code is ${opts.code}.\n\nIt expires in ${opts.expiresMinutes} minutes. If you didn't request it, ignore this email.`,
      react: <VerificationEmail code={opts.code} expiresMinutes={opts.expiresMinutes} />,
    });
    if (error) throw new Error(error.message);
  } catch (err) {
    console.error("[verification] Resend send failed", err);
    throw err;
  }
}

const codeStyle: CSSProperties = {
  margin: "24px 0 0 0",
  padding: "20px",
  border: `1px dashed ${DASHED}`,
  backgroundColor: SURFACE,
  fontFamily: MONO_STACK,
  fontSize: "32px",
  lineHeight: "1.2",
  letterSpacing: "0.3em",
  textIndent: "0.3em",
  textAlign: "center",
  fontVariantNumeric: "tabular-nums",
  color: INK,
};
