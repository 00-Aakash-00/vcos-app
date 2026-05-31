"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { signout } from "@/lib/auth/actions";
import { acceptInvitation } from "@/lib/funds/actions";

export function AcceptInvite({ token, fundName }: { token: string; fundName: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function accept() {
    setError(null);
    startTransition(async () => {
      const result = await acceptInvitation(token);
      if (result.ok) {
        toast(`Joined ${fundName}`);
        router.push("/");
        router.refresh();
      } else {
        setError(result.error);
      }
    });
  }

  return (
    <div className="flex flex-col gap-4">
      <Button onClick={accept} loading={pending} fullWidth>
        Accept invitation
      </Button>

      {error ? (
        <div className="flex flex-col gap-3">
          <FormError>{error}</FormError>
          <form action={signout}>
            <button
              type="submit"
              className="w-full text-center text-xs text-black/55 underline-offset-2 hover:text-black hover:underline"
            >
              Sign out and use a different account
            </button>
          </form>
        </div>
      ) : null}
    </div>
  );
}
