import type { Metadata } from "next";
import { LoginForm } from "@/components/auth/login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to VCOS.",
};

// Public auth form: a blocking navigation is fine here (we want the form, not a
// streamed shell), so opt out of the instant-navigation requirement.
export const instant = false;

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string }>;
}) {
  const params = await searchParams;
  const redirectTo =
    typeof params.redirect === "string" && params.redirect.startsWith("/") ? params.redirect : "/";
  return <LoginForm redirectTo={redirectTo} />;
}
