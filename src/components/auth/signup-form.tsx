"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { TextField } from "@/components/ui/text-field";
import { signup } from "@/lib/auth/actions";
import { gradientSerifAccentStyle, gradientTextClassName, monoFont } from "@/lib/brand-styles";

export function SignupForm({ redirectTo }: { redirectTo: string }) {
  const [state, formAction, pending] = useActionState(signup, null);
  const loginHref =
    redirectTo === "/" ? "/login" : `/login?redirect=${encodeURIComponent(redirectTo)}`;

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          VCOS / Create account
        </span>
        <h2 className="text-3xl font-medium tracking-tight text-black md:text-4xl">
          Start with{" "}
          <span
            className={`${gradientTextClassName} font-semibold italic`}
            style={gradientSerifAccentStyle}
          >
            conviction.
          </span>
        </h2>
        <p className="text-sm leading-snug text-black/55">
          Create your account. You can spin up a fund and invite your partners in seconds.
        </p>
      </header>

      <input type="hidden" name="redirect" value={redirectTo} />

      <div className="flex flex-col gap-4">
        <TextField
          label="Full name"
          name="name"
          type="text"
          autoComplete="name"
          required
          placeholder="Jane Partner"
        />
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="email"
          required
          placeholder="you@fund.com"
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          placeholder="At least 8 characters"
        />
      </div>

      {state?.ok === false ? <FormError>{state.error}</FormError> : null}

      <Button type="submit" loading={pending} fullWidth>
        Create account
      </Button>

      <p className="text-center text-xs text-black/55">
        Already have an account?{" "}
        <Link
          href={loginHref}
          className="font-medium text-black underline-offset-2 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </form>
  );
}
