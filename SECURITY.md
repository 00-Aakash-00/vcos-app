# Security Policy

VCOS handles diligence material, fund accounting, and LP-facing data, so we take security
seriously and appreciate responsible disclosure.

## Reporting a vulnerability

**Please do not open a public GitHub issue for security problems.**

Report vulnerabilities privately through GitHub Security Advisories:

1. Go to the **Security** tab of this repository.
2. Choose **Report a vulnerability** to open a private advisory.

Include as much as you can: affected component or route, a description of the impact, and steps to
reproduce. If GitHub private advisories are not available to you, contact the maintainer
[@00-Aakash-00](https://github.com/00-Aakash-00).

We will acknowledge your report, work with you on a fix, and credit you if you would like once the
issue is resolved. Please give us reasonable time to remediate before any public disclosure.

## Scope and handling

- **Secrets** are kept only in `.env.local`, which is gitignored. No API keys or service
  credentials are committed. If you ever find a secret in the git history, treat it as a
  vulnerability and report it.
- **Tenant isolation** is enforced by Supabase Row-Level Security. Reports that demonstrate
  cross-fund data access, RLS bypass, or privilege escalation are high priority.
- **Server-only keys** (`SUPABASE_SECRET_KEY`, `GROQ_API_KEY`, and the rest) must never be exposed
  to the client. A leak to a `NEXT_PUBLIC_` surface is in scope.
- The inbound pipeline is hardened against prompt injection and SSRF. Bypasses of those guards are
  in scope.

## Supported versions

This project is under active development. Security fixes are applied to the `main` branch.
