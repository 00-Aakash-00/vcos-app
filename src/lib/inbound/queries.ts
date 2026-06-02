import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

export interface Mailbox {
  localpart: string;
  address: string;
}

// Only the localpart is stored in the db; the full address is derived here so the
// domain stays env-driven (INBOUND_DOMAIN), matching the catch-all DNS setup.
export function inboundDomain(): string {
  return process.env.INBOUND_DOMAIN ?? "vcosai.com";
}

export function mailboxAddress(localpart: string): string {
  return `${localpart}@${inboundDomain()}`;
}

// RPCs return the `mailboxes` row (PostgREST may give an object or a single-element
// array depending on the codegen); normalize both.
function localpartOf(data: unknown): string | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (
    row &&
    typeof row === "object" &&
    typeof (row as { localpart?: unknown }).localpart === "string"
  ) {
    return (row as { localpart: string }).localpart;
  }
  return null;
}

// The current user's personal inbound mailbox. ensure_my_mailbox mints-if-absent
// (a backstop on top of the signup trigger), so this never returns null for a
// signed-in user.
export const getMyMailbox = cache(async (): Promise<Mailbox | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ensure_my_mailbox");
  if (error) return null;
  const localpart = localpartOf(data);
  return localpart ? { localpart, address: mailboxAddress(localpart) } : null;
});

// A fund's shared inbound mailbox (membership-checked in the RPC).
export const getFundMailbox = cache(async (fundId: string): Promise<Mailbox | null> => {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_fund_mailbox", { p_fund_id: fundId });
  if (error) return null;
  const localpart = localpartOf(data);
  return localpart ? { localpart, address: mailboxAddress(localpart) } : null;
});
