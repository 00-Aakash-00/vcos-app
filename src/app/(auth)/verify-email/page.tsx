import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { VerifyEmailForm } from "@/components/auth/verify-email-form";
import { getCurrentUser } from "@/lib/auth/queries";

export const metadata: Metadata = {
  title: "Verify email",
  description: "Confirm your VCOS email address.",
};

// Auth form gated on the session: a blocking navigation is fine here (we want
// the form, not a streamed shell), so opt out of the instant-navigation
// requirement.
export const instant = false;

export default async function VerifyEmailPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string }>;
}) {
  const params = await searchParams;
  const redirectTo =
    typeof params.redirect === "string" && params.redirect.startsWith("/") ? params.redirect : "/";
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return <VerifyEmailForm email={user.email ?? ""} redirectTo={redirectTo} />;
}
