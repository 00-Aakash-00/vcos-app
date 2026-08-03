"use client";

import { type CSSProperties, useActionState, useId } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { TextField } from "@/components/ui/text-field";
import { resendVerificationCode, signout, verifyEmail } from "@/lib/auth/actions";
import { gradientSerifAccentStyle, gradientTextClassName, monoFont } from "@/lib/brand-styles";

const TEXT_BUTTON =
  "text-xs font-medium text-black/55 underline-offset-2 transition-colors hover:text-black hover:underline disabled:cursor-not-allowed disabled:opacity-45";

// Inline, because the field's own text-sm outranks a Tailwind size class here.
// The text indent cancels the trailing letter-space so the code reads centered.
const CODE_INPUT: CSSProperties = {
  ...monoFont,
  fontSize: "18px",
  letterSpacing: "0.5em",
  textIndent: "0.5em",
};

export function VerifyEmailForm({ email, redirectTo }: { email: string; redirectTo: string }) {
  const [state, formAction, pending] = useActionState(verifyEmail, null);
  const [resendState, resendAction, resending] = useActionState(resendVerificationCode, null);
  const errorId = useId();

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          VCOS / Verify email
        </span>
        <h2 className="text-3xl font-medium tracking-tight text-black md:text-4xl">
          Confirm your{" "}
          <span
            className={`${gradientTextClassName} font-semibold italic`}
            style={gradientSerifAccentStyle}
          >
            email.
          </span>
        </h2>
        <p className="text-sm leading-snug text-black/55">
          We sent a 6-digit code to <span className="font-medium text-black">{email}</span>. Enter
          it below to finish setting up your account.
        </p>
      </header>

      <form action={formAction} className="flex flex-col gap-6">
        <input type="hidden" name="redirect" value={redirectTo} />

        <TextField
          label="Verification code"
          name="code"
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          autoFocus
          placeholder="000000"
          aria-describedby={state?.ok === false ? errorId : undefined}
          className="text-center tabular-nums"
          style={CODE_INPUT}
        />

        {state?.ok === false ? (
          <div id={errorId}>
            <FormError>{state.error}</FormError>
          </div>
        ) : null}

        <Button type="submit" loading={pending} fullWidth>
          Verify email
        </Button>
      </form>

      <div className="flex flex-col gap-3 border-black/15 border-t border-dashed pt-5">
        {resendState?.ok === true ? (
          <p className="text-xs leading-snug text-black/55">
            New code sent. It can take a minute to land.
          </p>
        ) : null}
        {resendState?.ok === false ? <FormError>{resendState.error}</FormError> : null}

        <div className="flex items-center justify-between gap-4">
          <form action={resendAction}>
            <button type="submit" disabled={resending} className={TEXT_BUTTON}>
              {resending ? "Sending…" : "Resend code"}
            </button>
          </form>
          <form action={signout}>
            <button type="submit" className={TEXT_BUTTON}>
              Use a different account
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
