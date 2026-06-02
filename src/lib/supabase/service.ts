import { createClient as createSupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

// Service-role client — SERVER ONLY. Bypasses RLS. Used by the inbound webhook
// (unauthenticated, no user session) and the Vercel Cron processor to write
// inbound_messages / inbound_attachments / company_profiles and upload to
// Storage. Never import this into a Client Component or expose the secret key.
//
// Every other surface in the app runs as anon/authenticated through the SSR
// client (src/lib/supabase/server.ts); this is the one deliberate exception,
// because Resend's webhook has no Supabase session to act on behalf of.
let client: ReturnType<typeof createSupabaseClient<Database>> | null = null;

export function createServiceClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url) throw new Error("NEXT_PUBLIC_SUPABASE_URL is not configured.");
  if (!key) throw new Error("SUPABASE_SECRET_KEY is not configured.");
  if (!client) {
    client = createSupabaseClient<Database>(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}
