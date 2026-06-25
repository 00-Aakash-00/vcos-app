// Local Resend inbound harness.
// Run from the repo root: `pnpm inbound:local`.
//
// It creates a temporary HTTPS tunnel and a temporary Resend webhook for
// email.received. The webhook signing secret is passed only to the child
// next-start process, then the webhook is deleted on exit. It prefers ngrok
// when available and falls back to LocalTunnel when ngrok is not authenticated.

import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import { Resend } from "resend";

type Child = ChildProcessWithoutNullStreams | null;
type TunnelProvider = "auto" | "ngrok" | "localtunnel";
type StartedTunnel =
  | { child: ChildProcessWithoutNullStreams; provider: "ngrok"; url: string }
  | {
      child: ChildProcessWithoutNullStreams;
      provider: "localtunnel";
      subdomain: string;
      url: string;
    };

function loadEnv(path = ".env.local") {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)\s*$/);
    if (!m || process.env[m[1]]) continue;
    let value = m[2].trim();
    const comment = value.match(/^([^"']*?)\s+#/);
    if (comment) value = comment[1].trim();
    process.env[m[1]] = value.replace(/^["']|["']$/g, "");
  }
}

function argValue(name: string, fallback: string): string {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function pipe(prefix: string, child: ChildProcessWithoutNullStreams) {
  child.stdout.on("data", (chunk) => process.stdout.write(`[${prefix}] ${chunk}`));
  child.stderr.on("data", (chunk) => process.stderr.write(`[${prefix}] ${chunk}`));
}

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
}

async function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net
      .connect(port, "127.0.0.1")
      .once("connect", () => {
        socket.destroy();
        resolve(true);
      })
      .once("error", () => resolve(false));
  });
}

async function waitForNgrokUrl(port: number): Promise<string> {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch("http://127.0.0.1:4040/api/tunnels");
      if (res.ok) {
        const json = (await res.json()) as {
          tunnels?: {
            public_url?: string;
            proto?: string;
            config?: { addr?: string };
          }[];
        };
        const httpsTunnels = (json.tunnels ?? []).filter((t) =>
          t.public_url?.startsWith("https://"),
        );
        const matching =
          httpsTunnels.find((t) => t.config?.addr?.includes(`:${port}`)) ?? httpsTunnels[0];
        if (matching?.public_url) return matching.public_url;
      }
    } catch {
      // ngrok's local API is not ready yet.
    }
    await sleep(500);
  }
  throw new Error("ngrok did not expose an HTTPS tunnel on http://127.0.0.1:4040.");
}

async function startNgrok(
  port: number,
): Promise<{ child: ChildProcessWithoutNullStreams; url: string }> {
  const child = spawn(process.env.NGROK_BIN ?? "ngrok", ["http", String(port)], {
    env: process.env,
  });
  pipe("ngrok", child);
  const exit = new Promise<never>((_, reject) => {
    child.once("exit", (code) => reject(new Error(`ngrok exited with code ${code}`)));
  });
  const url = await Promise.race([waitForNgrokUrl(port), exit]);
  return { child, url };
}

async function startLocaltunnel(
  port: number,
  subdomain = process.env.LOCALTUNNEL_SUBDOMAIN ?? `vcos-inbound-${randomUUID().slice(0, 8)}`,
): Promise<{ child: ChildProcessWithoutNullStreams; subdomain: string; url: string }> {
  const child = spawn(
    "pnpm",
    ["dlx", "localtunnel", "--port", String(port), "--subdomain", subdomain, "--print-requests"],
    {
      env: process.env,
    },
  );
  const url = await new Promise<string>((resolve, reject) => {
    const handle = (chunk: Buffer) => {
      const text = chunk.toString();
      process.stdout.write(`[localtunnel] ${text}`);
      const match = text.match(/https:\/\/[^\s]+/);
      if (match) resolve(match[0]);
    };
    child.stdout.on("data", handle);
    child.stderr.on("data", (chunk) => process.stderr.write(`[localtunnel] ${chunk}`));
    child.once("exit", (code) => reject(new Error(`localtunnel exited with code ${code}`)));
  });
  if (!new URL(url).hostname.startsWith(`${subdomain}.`)) {
    throw new Error(`LocalTunnel did not grant requested subdomain ${subdomain}; got ${url}.`);
  }
  return { child, subdomain, url };
}

async function startTunnel(port: number, provider: TunnelProvider): Promise<StartedTunnel> {
  if (provider === "ngrok") return { ...(await startNgrok(port)), provider };
  if (provider === "localtunnel") return { ...(await startLocaltunnel(port)), provider };

  try {
    return { ...(await startNgrok(port)), provider: "ngrok" };
  } catch (e) {
    process.stderr.write(
      `[ngrok] unavailable (${e instanceof Error ? e.message : e}); falling back to LocalTunnel\n`,
    );
    return { ...(await startLocaltunnel(port)), provider: "localtunnel" };
  }
}

loadEnv();

const port = Number(argValue("--port", process.env.PORT ?? "3001"));
if (!Number.isInteger(port) || port <= 0) throw new Error(`Invalid port: ${port}`);
const resend = new Resend(requireEnv("RESEND_API_KEY"));
const tunnelProvider = argValue(
  "--tunnel",
  process.env.TUNNEL_PROVIDER ?? "auto",
) as TunnelProvider;
if (!["auto", "ngrok", "localtunnel"].includes(tunnelProvider)) {
  throw new Error(`Invalid tunnel provider: ${tunnelProvider}`);
}

let tunnel: Child = null;
let next: Child = null;
let webhookId: string | null = null;
let cleaning = false;
let localtunnelSubdomain: string | null = null;

async function cleanup(exitCode = 0) {
  if (cleaning) return;
  cleaning = true;

  if (next && !next.killed) next.kill("SIGTERM");
  if (webhookId) {
    process.stdout.write(`[resend] deleting temporary webhook ${webhookId}\n`);
    try {
      const { error } = await resend.webhooks.remove(webhookId);
      if (error) process.stderr.write(`[resend] webhook delete failed: ${JSON.stringify(error)}\n`);
    } catch (e) {
      process.stderr.write(
        `[resend] webhook delete failed: ${e instanceof Error ? e.message : e}\n`,
      );
    }
  }
  if (tunnel && !tunnel.killed) tunnel.kill("SIGTERM");
  process.exit(exitCode);
}

process.on("SIGINT", () => void cleanup(130));
process.on("SIGTERM", () => void cleanup(143));
process.on("uncaughtException", (e) => {
  console.error(e);
  void cleanup(1);
});
process.on("unhandledRejection", (e) => {
  console.error(e);
  void cleanup(1);
});

if (await portInUse(port)) {
  throw new Error(
    `Port ${port} is already in use. Stop the existing VCOS server before running this.`,
  );
}

async function restartLocaltunnel() {
  if (!localtunnelSubdomain || cleaning) return;

  try {
    process.stderr.write(
      `[localtunnel] tunnel exited; restarting subdomain ${localtunnelSubdomain}\n`,
    );
    const restarted = await startLocaltunnel(port, localtunnelSubdomain);
    tunnel = restarted.child;
    tunnel.once("exit", (code) => {
      if (!cleaning) void restartLocaltunnel();
      if (!cleaning && code && code !== 0) {
        process.stderr.write(`[localtunnel] exited with code ${code}; attempting restart\n`);
      }
    });
  } catch (e) {
    console.error(`[localtunnel] restart failed: ${e instanceof Error ? e.message : e}`);
    void cleanup(1);
  }
}

const openedTunnel = await startTunnel(port, tunnelProvider);
tunnel = openedTunnel.child;
localtunnelSubdomain = openedTunnel.provider === "localtunnel" ? openedTunnel.subdomain : null;
tunnel.once("exit", (code) => {
  if (!cleaning) {
    if (openedTunnel.provider === "localtunnel") {
      void restartLocaltunnel();
    } else {
      console.error(`[${openedTunnel.provider}] exited with code ${code}`);
      void cleanup(code ?? 1);
    }
  }
});

const publicUrl = openedTunnel.url;
const endpoint = `${publicUrl}/api/inbound/resend`;
process.stdout.write(`[${openedTunnel.provider}] inbound endpoint ${endpoint}\n`);

const created = await resend.webhooks.create({
  endpoint,
  events: ["email.received"],
});
if (created.error || !created.data) {
  throw new Error(`Resend webhook create failed: ${JSON.stringify(created.error ?? "no data")}`);
}
webhookId = created.data.id;
process.stdout.write(`[resend] temporary webhook ${webhookId} created for email.received\n`);

next = spawn("pnpm", ["exec", "next", "start", "-p", String(port)], {
  env: {
    ...process.env,
    PORT: String(port),
    RESEND_WEBHOOK_SECRET: created.data.signing_secret,
  },
});
pipe("next", next);
next.once("exit", (code) => {
  if (!cleaning) {
    console.error(`[next] exited with code ${code}`);
    void cleanup(code ?? 1);
  }
});

process.stdout.write(
  [
    "",
    "[ready] VCOS local inbound is running.",
    `[ready] App: http://localhost:${port}`,
    `[ready] Webhook: ${endpoint}`,
    "[ready] Press Ctrl+C to delete the temporary Resend webhook and stop.",
    "",
  ].join("\n"),
);
