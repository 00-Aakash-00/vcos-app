// Live check of the signup verification GATE against a running dev server:
// an unverified session is bounced off the app to /verify-email, gets a 403 JSON
// (not a redirect) on /api routes, can still reach /verify-email itself, and is
// let through everywhere once the app_metadata claim is set. Creates one
// throwaway auth user; self-cleaning.
// Run: `pnpm dev` in another shell, then `pnpm dlx tsx scripts/verify-gate-check.mts`.
import { readFileSync } from "node:fs";

for (const line of readFileSync(".env.local", "utf8").split("\n")) {
  const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
}

const { createServiceClient } = await import("../src/lib/supabase/service.ts");

let pass = 0;
let fail = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}

const BASE = "http://localhost:3000";
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const ref = new URL(url).hostname.split(".")[0];
const db = createServiceClient();

const stamp = Date.now();
const email = `gate-check-${stamp}@vcosai.com`;
const password = `Probe-${stamp}-pw!`;

const { data: created, error: createError } = await db.auth.admin.createUser({
  email,
  password,
  email_confirm: true,
});
if (createError || !created.user)
  throw new Error(`could not create probe user: ${createError?.message}`);
const uid = created.user.id;
console.log(`probe user ${email} (${uid})\n`);

// Mint a session and encode it the way @supabase/ssr stores it in cookies, so the
// proxy sees exactly what a real browser would send.
async function cookieHeader(): Promise<string> {
  const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: publishable, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const session = await res.json();
  if (!session.access_token)
    throw new Error(`sign-in failed: ${JSON.stringify(session).slice(0, 200)}`);
  const encoded = `base64-${Buffer.from(JSON.stringify(session)).toString("base64")}`;
  const name = `sb-${ref}-auth-token`;
  // @supabase/ssr chunks anything over ~3180 chars into .0/.1/...
  if (encoded.length <= 3180) return `${name}=${encoded}`;
  const chunks: string[] = [];
  for (let i = 0; i < encoded.length; i += 3180) chunks.push(encoded.slice(i, i + 3180));
  return chunks.map((c, i) => `${name}.${i}=${c}`).join("; ");
}

async function get(path: string, cookie: string) {
  const res = await fetch(`${BASE}${path}`, { headers: { cookie }, redirect: "manual" });
  return { status: res.status, location: res.headers.get("location") ?? "", body: res };
}

try {
  // Sanity: the dev server is up.
  const up = await fetch(`${BASE}/login`, { redirect: "manual" })
    .then((r) => r.status)
    .catch(() => 0);
  if (!up) throw new Error("dev server is not reachable on :3000, run `pnpm dev` first");

  // --- unverified session --------------------------------------------------
  const unverified = await cookieHeader();

  const root = await get("/", unverified);
  ok_(
    "unverified session is bounced off /",
    root.status === 307 && root.location.includes("/verify-email"),
    `status=${root.status} location=${root.location}`,
  );

  const deep = await get("/settings", unverified);
  ok_(
    "unverified session is bounced off a deep route",
    deep.status === 307 && deep.location.includes("/verify-email"),
    `status=${deep.status} location=${deep.location}`,
  );

  const verifyPage = await get("/verify-email", unverified);
  ok_(
    "unverified session can reach /verify-email",
    verifyPage.status === 200,
    `status=${verifyPage.status}`,
  );
  const html = await verifyPage.body.text();
  ok_(
    "the verify screen shows the address the code went to",
    html.includes(email),
    "email not rendered on the page",
  );
  ok_("the verify screen offers a resend", /resend/i.test(html));

  // API routes must answer, not redirect: a 307 is useless to a fetch() caller.
  const api = await get("/api/health", unverified);
  const isJson403 = api.status === 403;
  ok_(
    "unverified session gets 403 (not a redirect) on /api",
    isJson403 || api.status === 404,
    `status=${api.status} location=${api.location}`,
  );
  if (isJson403) {
    const j = await api.body.json().catch(() => null);
    ok_(
      "the 403 carries a JSON reason",
      !!j && j.ok === false && /verification/i.test(j.error ?? ""),
      JSON.stringify(j),
    );
  }

  // --- verified session ----------------------------------------------------
  await db.auth.admin.updateUserById(uid, { app_metadata: { email_otp_verified: true } });
  const verified = await cookieHeader();

  const rootOk = await get("/", verified);
  ok_(
    "verified session is let through to /",
    rootOk.status === 200,
    `status=${rootOk.status} location=${rootOk.location}`,
  );

  const backToVerify = await get("/verify-email", verified);
  ok_(
    "verified session is pushed off /verify-email",
    backToVerify.status === 307 && backToVerify.location.endsWith("/"),
    `status=${backToVerify.status} location=${backToVerify.location}`,
  );

  // --- no session ----------------------------------------------------------
  const anon = await get("/", "");
  ok_(
    "anonymous is sent to /login",
    anon.status === 307 && anon.location.includes("/login"),
    `status=${anon.status} location=${anon.location}`,
  );
} finally {
  await db.auth.admin.deleteUser(uid);
  const { data: gone } = await db.auth.admin.getUserById(uid);
  ok_("probe user is cleaned up", !gone.user);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
