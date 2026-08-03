// SSRF guard checks for src/lib/inbound/ssrf.ts: blocked schemes, blocked literal IPs,
// a public host that yields a pinnable public unicast IP, and a local 302 into the
// cloud-metadata address that must be refused on the redirect hop, never followed.
// Cases that need the public internet to be reachable print SKIP, not PASS.
// Run: `pnpm dlx tsx scripts/ssrf-pinning-check.mts`.
import { lookup } from "node:dns/promises";
import { createServer } from "node:http";
import ipaddr from "ipaddr.js";
import { assertSafeUrl, safeFetch } from "../src/lib/inbound/ssrf.ts";

let pass = 0;
let fail = 0;
let skip = 0;
function ok_(name: string, cond: boolean, detail = "") {
  console.log(`${cond ? "PASS" : "FAIL"} ${name}${cond ? "" : ` -- ${detail}`}`);
  cond ? pass++ : fail++;
}
function skip_(name: string, reason: string) {
  console.log(`SKIP ${name} -- ${reason}`);
  skip++;
}

const msgOf = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isOffline = (m: string) => /ENOTFOUND|EAI_AGAIN|getaddrinfo|ECONNREFUSED|timed out/i.test(m);

async function rejects(name: string, raw: string, expect: RegExp) {
  try {
    await assertSafeUrl(raw);
    ok_(name, false, "assertSafeUrl resolved instead of throwing");
  } catch (e) {
    const m = msgOf(e);
    ok_(name, expect.test(m), `wrong error: ${m}`);
  }
}

// ---- blocked schemes ----
await rejects("rejects file:///etc/passwd", "file:///etc/passwd", /blocked scheme/);
await rejects(
  "rejects gopher://127.0.0.1:6379/_INFO",
  "gopher://127.0.0.1:6379/_INFO",
  /blocked scheme/,
);

// ---- blocked literal IPs (metadata, loopback, RFC1918) ----
for (const ip of ["169.254.169.254", "127.0.0.1", "10.0.0.1", "192.168.1.1"]) {
  await rejects(
    `rejects literal http://${ip}/`,
    `http://${ip}/`,
    new RegExp(`blocked host IP: ${ip}`),
  );
}

// ---- a public host resolves to a pinnable public unicast IP ----
const PUBLIC_CASE = "accepts http://example.com/ and pins a public unicast IP";
try {
  const { url, pinnedIp, family } = await assertSafeUrl("http://example.com/");
  const parsed = ipaddr.parse(pinnedIp);
  const resolved = await lookup("example.com", { all: true });
  ok_(
    PUBLIC_CASE,
    url.hostname === "example.com" &&
      parsed.range() === "unicast" &&
      family === (parsed.kind() === "ipv6" ? 6 : 4) &&
      resolved.some((r) => r.address === pinnedIp),
    `pinnedIp=${pinnedIp} family=${family} range=${parsed.range()}`,
  );
} catch (e) {
  const m = msgOf(e);
  if (isOffline(m)) skip_(PUBLIC_CASE, `DNS unavailable: ${m}`);
  else ok_(PUBLIC_CASE, false, m);
}

// ---- a 302 into the metadata address must not be followed ----
let hits = 0;
const server = createServer((_req, res) => {
  hits++;
  res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" });
  res.end();
});
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
const address = server.address();
const port = typeof address === "object" && address ? address.port : 0;
const base = `http://127.0.0.1:${port}/`;

try {
  // safeFetch never even opens the connection: the loopback origin is blocked at hop 0.
  try {
    await safeFetch(base, { timeoutMs: 3_000 });
    ok_("safeFetch refuses the loopback origin", false, "safeFetch resolved");
  } catch (e) {
    const m = msgOf(e);
    ok_(
      "safeFetch refuses the loopback origin",
      /blocked host IP: 127\.0\.0\.1/.test(m) && hits === 0,
      `${m} (server hits=${hits})`,
    );
  }

  // Take the real Location header off the local server, then run the exact hop
  // expression safeFetch runs on every redirect. It must reject the metadata address.
  const probe = await fetch(base, { redirect: "manual" });
  const loc = probe.headers.get("location") ?? "";
  ok_(
    "local server served the 302 to the metadata address",
    hits === 1 && loc !== "",
    `hits=${hits} location=${loc}`,
  );
  await rejects(
    "redirect hop to the metadata address is blocked",
    new URL(loc, base).toString(),
    /blocked host IP: 169\.254\.169\.254/,
  );

  skip_(
    "safeFetch follows the local 302 and throws on the hop",
    "the 302 server can only bind a loopback/private address, which hop 0 correctly blocks, so safeFetch cannot reach it. The hop check above covers the same code path",
  );

  // ---- the pinned-agent path still completes a real request (needs the internet) ----
  const LIVE_CASE = "safeFetch completes over the pinned agent (https://example.com/)";
  try {
    const res = await safeFetch("https://example.com/", { timeoutMs: 8_000 });
    ok_(
      LIVE_CASE,
      res.status === 200 && res.body.length > 0,
      `status=${res.status} bytes=${res.body.length}`,
    );
  } catch (e) {
    const m = msgOf(e);
    if (isOffline(m)) skip_(LIVE_CASE, `network unavailable: ${m}`);
    else ok_(LIVE_CASE, false, m);
  }

  skip_(
    "a live DNS-rebinding race is defeated by the pin",
    "requires an authoritative DNS server that answers differently per lookup. node's getaddrinfo cannot be redirected per-process, so this is not testable here",
  );
} finally {
  server.close();
}

console.log(`\n${pass} passed, ${fail} failed, ${skip} skipped`);
if (fail > 0) process.exit(1);
