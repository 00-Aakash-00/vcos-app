"use client";

import Link from "next/link";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { TextField } from "@/components/ui/text-field";
import { login } from "@/lib/auth/actions";
import { gradientSerifAccentStyle, gradientTextClassName, monoFont } from "@/lib/brand-styles";

export function LoginForm({ redirectTo }: { redirectTo: string }) {
  const [state, formAction, pending] = useActionState(login, null);
  const signupHref =
    redirectTo === "/" ? "/signup" : `/signup?redirect=${encodeURIComponent(redirectTo)}`;

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <header className="flex flex-col gap-3">
        <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
          VCOS / Sign in
        </span>
        <h2 className="text-3xl font-medium tracking-tight text-black md:text-4xl">
          Welcome{" "}
          <span
            className={`${gradientTextClassName} font-semibold italic`}
            style={gradientSerifAccentStyle}
          >
            back.
          </span>
        </h2>
        <p className="text-sm leading-snug text-black/55">
          Sign in to your funds and personal workspace.
        </p>
      </header>

      <input type="hidden" name="redirect" value={redirectTo} />

      <div className="flex flex-col gap-4">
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
          autoComplete="current-password"
          required
          placeholder="••••••••"
        />
      </div>

      {state?.ok === false ? <FormError>{state.error}</FormError> : null}

      <Button type="submit" loading={pending} fullWidth>
        Sign in
      </Button>

      <p className="text-center text-xs text-black/55">
        New to VCOS?{" "}
        <Link
          href={signupHref}
          className="font-medium text-black underline-offset-2 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </form>
  );
}
