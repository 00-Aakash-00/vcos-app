// Background site ingestion for due diligence. Crawl a company's own website and
// land each diligence-critical page as a citeable clarity_documents link-row
// (source_url set, tagged doc_type 'website'), so it flows through the existing
// enrich -> wiki -> DD-context pipeline and shows in the data room's Links group.
//
// Runs OFF the DD run-start critical path (kicked from startDdRun via after(), with
// a cron backstop in /api/cron/dd), so a slow multi-minute crawl never blocks or
// times out a claimed run. Pages are inserted parse_status 'parsed' so workstream
// agents can read them immediately; analysis_status 'pending' lets the cron
// (processPendingDocs) write the one-line summary and fold them into the wiki.
//
// Idempotent: skips pages already stored for the profile (compared by canonical
// source_url), so both triggers and a cron resume converge without duplicates.

import { canonicalize, crawlSite } from "@/lib/inbound/crawl";
import { createServiceClient } from "@/lib/supabase/service";

// A short, human-readable title for the page row: the page title, else the last
// path segment, else the host.
function filenameForPage(url: string, title: string | null): string {
  const t = (title ?? "").trim();
  if (t) return t.slice(0, 200);
  try {
    const u = new URL(url);
    const seg = u.pathname.split("/").filter(Boolean).pop();
    return seg ? decodeURIComponent(seg).slice(0, 200) : u.hostname;
  } catch {
    return "Web page";
  }
}

// Crawl companyProfile.website and store the diligence-critical pages. Never throws
// destructively; returns the count added.
export async function ingestCompanySite(companyProfileId: string): Promise<{ added: number }> {
  const svc = createServiceClient();
  let added = 0;
  let attempted = false;
  try {
    const { data: profile } = await svc
      .from("company_profiles")
      .select("website")
      .eq("id", companyProfileId)
      .maybeSingle();
    const website = profile?.website?.trim();
    if (!website) return { added: 0 };
    attempted = true;

    // Idempotency: the canonical source_urls already stored for this profile (covers
    // a prior crawl AND any link the user added manually under a different form).
    const { data: existing } = await svc
      .from("clarity_documents")
      .select("source_url")
      .eq("company_profile_id", companyProfileId)
      .not("source_url", "is", null);
    const have = new Set<string>();
    for (const r of existing ?? []) {
      const c = r.source_url ? canonicalize(r.source_url) : null;
      if (c) have.add(c);
    }

    const { pages } = await crawlSite(website);
    for (const page of pages) {
      const cu = canonicalize(page.url) ?? page.url;
      if (have.has(cu)) continue;
      have.add(cu);
      const { error } = await svc.from("clarity_documents").insert({
        company_profile_id: companyProfileId,
        kind: "research",
        // 'website' is excluded from the AI classifier; doc_type_source 'user' keeps
        // enrichment from reclassifying it, so it stays tagged as self-published.
        doc_type: "website",
        doc_type_source: "user",
        filename: filenameForPage(page.url, page.title),
        content_type: "text/markdown",
        content_length: Buffer.byteLength(page.text, "utf8"),
        storage_path: null,
        parse_status: "parsed",
        markdown: page.text,
        source: "upload",
        source_url: cu,
        created_by: null,
      });
      if (error) {
        // 23505 = the partial unique index rejecting a page already stored (expected,
        // idempotent). Anything else is a real failure worth surfacing, not swallowing.
        if (error.code !== "23505") {
          console.error("[ingest] insert failed", cu, error.message);
        }
      } else {
        added++;
      }
    }
  } catch (e) {
    // Never throw out of this background task (honors the cron/after() contract).
    console.error("[ingest] site ingest failed", companyProfileId, e);
  } finally {
    // Stamp any real attempt (success, partial, or error) in a finally so the cron
    // backstop crawls each site at most once and never loops on an unreachable or
    // erroring site. Skipped only when there was no website to crawl.
    if (attempted) {
      try {
        await svc
          .from("company_profiles")
          .update({ site_crawled_at: new Date().toISOString() })
          .eq("id", companyProfileId);
      } catch (e) {
        console.error("[ingest] site_crawled_at stamp failed", companyProfileId, e);
      }
    }
  }
  return { added };
}

// Cron backstop: ingest the site of any investment with an in-flight DD run that
// has not been crawled yet (covers a dropped after() from startDdRun). Bounded.
export async function ingestPendingSites(maxProfiles = 3): Promise<{ ingested: string[] }> {
  const svc = createServiceClient();
  const { data: runs } = await svc
    .from("dd_runs")
    .select("company_profile_id")
    .in("status", ["queued", "running"])
    .limit(20);
  const profileIds = [...new Set((runs ?? []).map((r) => r.company_profile_id))];

  const ingested: string[] = [];
  for (const pid of profileIds) {
    if (ingested.length >= maxProfiles) break;
    // Crawl each site at most once from the cron (startDdRun's after() hook is the
    // primary trigger). site_crawled_at is stamped after any attempt, so a missing
    // website or a site that yields nothing is never re-crawled tick after tick.
    const { data: prof } = await svc
      .from("company_profiles")
      .select("website, site_crawled_at")
      .eq("id", pid)
      .maybeSingle();
    if (!prof?.website || prof.site_crawled_at) continue;
    const { added } = await ingestCompanySite(pid).catch((e) => {
      console.error("[cron/dd] site ingest failed", pid, e);
      return { added: 0 };
    });
    if (added > 0) ingested.push(pid);
  }
  return { ingested };
}
