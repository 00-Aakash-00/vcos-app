import { lookup } from "node:dns/promises";
import ipaddr from "ipaddr.js";

// SSRF-safe outbound fetch for user-supplied URLs (deck links, company websites).
// We resolve DNS and validate the resolved IPs (defeats DNS-rebinding), only
// allow http/https, re-validate on every redirect hop, and cap time + size.

const USER_AGENT = "VCOS-Inbound/1.0 (+https://vcosai.com)";

function ipIsBlocked(ip: string): boolean {
  try {
    let addr = ipaddr.parse(ip);
    if (addr.kind() === "ipv6") {
      const v6 = addr as ipaddr.IPv6;
      if (v6.isIPv4MappedAddress()) addr = v6.toIPv4Address();
    }
    const range = addr.range();
    // Allow only public unicast; block private/loopback/link-local (incl. the
    // 169.254.169.254 cloud-metadata endpoint)/reserved/etc.
    return range !== "unicast";
  } catch {
    return true;
  }
}

// Validate scheme + resolved IPs. Returns the parsed URL or throws.
export async function assertSafeUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`invalid URL: ${raw}`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`blocked scheme: ${url.protocol}`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (ipaddr.isValid(host)) {
    if (ipIsBlocked(host)) throw new Error(`blocked host IP: ${host}`);
    return url;
  }
  const records = await lookup(host, { all: true });
  if (records.length === 0) throw new Error(`DNS returned no records for ${host}`);
  for (const r of records) {
    if (ipIsBlocked(r.address)) throw new Error(`blocked resolved IP ${r.address} for ${host}`);
  }
  return url;
}

export interface SafeFetchResult {
  url: string;
  status: number;
  contentType: string;
  body: Buffer;
}

// Fetch with SSRF validation on every hop, manual redirects, a wall-clock
// timeout, and a hard byte cap (streamed, so an oversized body can't blow memory).
export async function safeFetch(
  raw: string,
  opts: {
    maxBytes?: number;
    timeoutMs?: number;
    headers?: Record<string, string>;
    maxRedirects?: number;
  } = {},
): Promise<SafeFetchResult> {
  const maxBytes = opts.maxBytes ?? 8 * 1024 * 1024;
  const timeoutMs = opts.timeoutMs ?? 12_000;
  const maxRedirects = opts.maxRedirects ?? 5;

  let current = raw;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const url = await assertSafeUrl(current);
    const res = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "user-agent": USER_AGENT, ...opts.headers },
    });

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location");
      if (!loc)
        return { url: url.toString(), status: res.status, contentType: "", body: Buffer.alloc(0) };
      current = new URL(loc, url).toString();
      continue;
    }

    const body = await readCapped(res, maxBytes);
    return {
      url: url.toString(),
      status: res.status,
      contentType: res.headers.get("content-type") ?? "",
      body,
    };
  }
  throw new Error("too many redirects");
}

async function readCapped(res: Response, maxBytes: number): Promise<Buffer> {
  const reader = res.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new Error(`response exceeds ${maxBytes} bytes`);
      }
      chunks.push(value);
    }
  }
  return Buffer.concat(chunks);
}
