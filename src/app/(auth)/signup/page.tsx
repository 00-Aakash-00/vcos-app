import type { Metadata } from "next";
import { SignupForm } from "@/components/auth/signup-form";

export const metadata: Metadata = {
  title: "Create account",
  description: "Create your VCOS account.",
};

// Public auth form: a blocking navigation is fine here (we want the form, not a
// streamed shell), so opt out of the instant-navigation requirement.
export const instant = false;

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string }>;
}) {
  const params = await searchParams;
  const redirectTo =
    typeof params.redirect === "string" && params.redirect.startsWith("/") ? params.redirect : "/";
  return <SignupForm redirectTo={redirectTo} />;
}
