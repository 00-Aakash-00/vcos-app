// Mock inbound deal-flow data for the Flow view. Seeded fixtures only, no DB yet.
// Dates are static ISO strings (never computed at render) so server/client markup matches.

export type DealStatus = "new" | "reviewing" | "diligence" | "passed" | "intro_requested";

export type DealStage = "Pre-seed" | "Seed" | "Series A" | "Series B" | "Series C";

export type DealSource =
  | { kind: "warm_intro"; via: string }
  | { kind: "inbound" }
  | { kind: "scout"; via: string }
  | { kind: "conference"; via: string };

export interface Founder {
  name: string;
  role: string;
  priorCompany?: string;
}

export interface Deal {
  id: string;
  company: string;
  oneLiner: string;
  sector: string;
  stage: DealStage;
  roundSizeUsd: number;
  valuationUsd: number;
  askUsd: number;
  ownershipPct: number;
  dateReceived: string; // ISO "YYYY-MM-DD"
  source: DealSource;
  founders: Founder[];
  thesisFitScore: number; // 0–100
  status: DealStatus;
  location: string;
  memoSnippet: string;
  fitVerdict: string; // one-word/short verdict surfaced in the drawer
}

export const STATUS_META: Record<
  DealStatus,
  { label: string; tone: "neutral" | "strong" | "muted" }
> = {
  new: { label: "New", tone: "neutral" },
  reviewing: { label: "Reviewing", tone: "strong" },
  diligence: { label: "Diligence", tone: "strong" },
  intro_requested: { label: "Intro requested", tone: "neutral" },
  passed: { label: "Passed", tone: "muted" },
};

export const STATUS_ORDER: DealStatus[] = [
  "new",
  "reviewing",
  "diligence",
  "intro_requested",
  "passed",
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function formatUsd(n: number): string {
  if (n >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(1)}B`;
  if (n >= 1_000_000) {
    const m = n / 1_000_000;
    return `$${m < 10 ? m.toFixed(1) : String(Math.round(m))}M`;
  }
  return `$${Math.round(n / 1_000)}K`;
}

export function formatPct(n: number): string {
  return `${n.toFixed(1)}%`;
}

export function formatDate(iso: string): string {
  const [, month, day] = iso.split("-");
  return `${MONTHS[Number(month) - 1]} ${Number(day)}`;
}

export function sourceLabel(source: DealSource): string {
  switch (source.kind) {
    case "warm_intro":
      return `Warm intro · ${source.via}`;
    case "scout":
      return `Scout · ${source.via}`;
    case "conference":
      return `Conference · ${source.via}`;
    default:
      return "Inbound";
  }
}

export const DEALS: Deal[] = [
  {
    id: "DF-2041",
    company: "Cohereon",
    oneLiner: "Schema-aware ETL that self-heals when upstream APIs drift.",
    sector: "Data infra",
    stage: "Seed",
    roundSizeUsd: 6_000_000,
    valuationUsd: 34_000_000,
    askUsd: 2_500_000,
    ownershipPct: 7.4,
    dateReceived: "2026-05-27",
    source: { kind: "warm_intro", via: "Guillermo Rauch" },
    founders: [
      { name: "Dana Whitfield", role: "Co-founder & CEO", priorCompany: "ex-Snowflake" },
      { name: "Param Iyer", role: "Co-founder & CTO", priorCompany: "ex-Fivetran" },
    ],
    thesisFitScore: 88,
    status: "reviewing",
    location: "San Francisco, CA",
    memoSnippet:
      "Pipelines that repair themselves are a durable wedge into the modern data stack. Strong founder-market fit; ask is reasonable for the round.",
    fitVerdict: "strong fit",
  },
  {
    id: "DF-2040",
    company: "Lattica Health",
    oneLiner: "Prior-auth automation for specialty clinics, paid per approval.",
    sector: "Health AI",
    stage: "Series A",
    roundSizeUsd: 18_000_000,
    valuationUsd: 92_000_000,
    askUsd: 6_000_000,
    ownershipPct: 6.5,
    dateReceived: "2026-05-26",
    source: { kind: "inbound" },
    founders: [{ name: "Maya Okafor", role: "Founder & CEO", priorCompany: "ex-Oscar Health" }],
    thesisFitScore: 71,
    status: "new",
    location: "Boston, MA",
    memoSnippet:
      "Outcome-based pricing aligns incentives, but payer concentration is a risk. Wants a fast process; pricing power still unproven.",
    fitVerdict: "needs work",
  },
  {
    id: "DF-2039",
    company: "Foundry Mesh",
    oneLiner: "Container scheduling for GPU fleets across clouds.",
    sector: "Infra",
    stage: "Seed",
    roundSizeUsd: 4_500_000,
    valuationUsd: 28_000_000,
    askUsd: 2_000_000,
    ownershipPct: 7.1,
    dateReceived: "2026-05-24",
    source: { kind: "warm_intro", via: "Elad Gil" },
    founders: [
      { name: "Theo Marchetti", role: "Co-founder & CEO", priorCompany: "ex-CoreWeave" },
      { name: "Wen Li", role: "Co-founder & CTO", priorCompany: "ex-Google" },
    ],
    thesisFitScore: 82,
    status: "diligence",
    location: "Seattle, WA",
    memoSnippet:
      "GPU scheduling is acute pain for AI-native teams. Crowded category, but the cross-cloud angle and team pedigree stand out.",
    fitVerdict: "strong fit",
  },
  {
    id: "DF-2038",
    company: "Margin",
    oneLiner: "Spreadsheet-native modeling copilot for FP&A teams.",
    sector: "Fintech / SaaS",
    stage: "Pre-seed",
    roundSizeUsd: 1_800_000,
    valuationUsd: 11_000_000,
    askUsd: 750_000,
    ownershipPct: 6.8,
    dateReceived: "2026-05-23",
    source: { kind: "scout", via: "Anika Rao" },
    founders: [{ name: "Cole Bennett", role: "Founder & CEO", priorCompany: "ex-Ramp" }],
    thesisFitScore: 64,
    status: "new",
    location: "New York, NY",
    memoSnippet:
      "Lives where finance teams already work. Early, single founder, and the moat past the copilot wrapper is the open question.",
    fitVerdict: "too early",
  },
  {
    id: "DF-2037",
    company: "Verdant Grid",
    oneLiner: "Battery-arbitrage trading agent for commercial storage.",
    sector: "Climate / Energy",
    stage: "Series A",
    roundSizeUsd: 22_000_000,
    valuationUsd: 140_000_000,
    askUsd: 7_000_000,
    ownershipPct: 5.0,
    dateReceived: "2026-05-09",
    source: { kind: "inbound" },
    founders: [
      { name: "Priya Nandakumar", role: "Founder & CEO", priorCompany: "ex-Tesla Energy" },
    ],
    thesisFitScore: 59,
    status: "passed",
    location: "Austin, TX",
    memoSnippet:
      "Regulatory and hardware exposure sit outside our thesis. Strong team, wrong shape for this fund.",
    fitVerdict: "off thesis",
  },
  {
    id: "DF-2036",
    company: "Tessera Labs",
    oneLiner: "Confidential compute runtime for regulated AI workloads.",
    sector: "Security infra",
    stage: "Seed",
    roundSizeUsd: 7_500_000,
    valuationUsd: 40_000_000,
    askUsd: 3_000_000,
    ownershipPct: 7.5,
    dateReceived: "2026-05-22",
    source: { kind: "warm_intro", via: "Olivia Chen" },
    founders: [
      { name: "Raffi Sarkisian", role: "Co-founder & CEO", priorCompany: "ex-Cloudflare" },
      { name: "Hana Watanabe", role: "Co-founder & CTO", priorCompany: "ex-NVIDIA" },
    ],
    thesisFitScore: 91,
    status: "reviewing",
    location: "San Francisco, CA",
    memoSnippet:
      "Confidential compute is becoming table stakes for regulated AI. Best founding team we have seen in the category this quarter.",
    fitVerdict: "high conviction",
  },
  {
    id: "DF-2035",
    company: "Quill & Ledger",
    oneLiner: "Audit-ready bookkeeping agent for venture-backed startups.",
    sector: "Fintech",
    stage: "Seed",
    roundSizeUsd: 5_000_000,
    valuationUsd: 30_000_000,
    askUsd: 2_500_000,
    ownershipPct: 8.3,
    dateReceived: "2026-05-21",
    source: { kind: "inbound" },
    founders: [{ name: "Grace Abara", role: "Founder & CEO", priorCompany: "ex-Pilot" }],
    thesisFitScore: 76,
    status: "new",
    location: "Remote",
    memoSnippet:
      "Bookkeeping is a crowded space, but audit-readiness for venture-backed teams is a sharp wedge. Worth a first call.",
    fitVerdict: "promising",
  },
  {
    id: "DF-2034",
    company: "Driftwood",
    oneLiner: "Session-replay grounded eval harness for LLM products.",
    sector: "Dev tools",
    stage: "Pre-seed",
    roundSizeUsd: 2_200_000,
    valuationUsd: 14_000_000,
    askUsd: 1_000_000,
    ownershipPct: 7.1,
    dateReceived: "2026-05-19",
    source: { kind: "conference", via: "Sarah Guo" },
    founders: [{ name: "Ibrahim Qureshi", role: "Founder & CEO", priorCompany: "ex-Datadog" }],
    thesisFitScore: 80,
    status: "diligence",
    location: "San Francisco, CA",
    memoSnippet:
      "Evals grounded in real sessions beat synthetic benchmarks. Right squarely on our AI-tooling thesis; early but sharp.",
    fitVerdict: "strong fit",
  },
  {
    id: "DF-2033",
    company: "Halyard Logistics",
    oneLiner: "Freight brokerage copilot that quotes lanes in seconds.",
    sector: "Logistics / AI",
    stage: "Series A",
    roundSizeUsd: 16_000_000,
    valuationUsd: 85_000_000,
    askUsd: 5_000_000,
    ownershipPct: 5.9,
    dateReceived: "2026-05-18",
    source: { kind: "warm_intro", via: "Marcelo Reyes" },
    founders: [{ name: "Dylan Frost", role: "Co-founder & CEO", priorCompany: "ex-Flexport" }],
    thesisFitScore: 68,
    status: "reviewing",
    location: "Chicago, IL",
    memoSnippet:
      "Margins in brokerage are thin and incumbents move fast. Copilot is real, but the wedge to a platform needs proof.",
    fitVerdict: "needs work",
  },
  {
    id: "DF-2032",
    company: "Northbeam Robotics",
    oneLiner: "Vision-guided picking arms for mid-market 3PL warehouses.",
    sector: "Robotics",
    stage: "Series B",
    roundSizeUsd: 40_000_000,
    valuationUsd: 260_000_000,
    askUsd: 10_000_000,
    ownershipPct: 3.8,
    dateReceived: "2026-04-30",
    source: { kind: "inbound" },
    founders: [{ name: "Sofia Reyes", role: "Founder & CEO", priorCompany: "ex-Symbotic" }],
    thesisFitScore: 55,
    status: "passed",
    location: "Pittsburgh, PA",
    memoSnippet:
      "Capital intensity and stage are past our entry point. Impressive deployments, but the round is too late for us.",
    fitVerdict: "too late",
  },
  {
    id: "DF-2031",
    company: "Sundial",
    oneLiner: "Usage-based billing engine for AI API companies.",
    sector: "Fintech infra",
    stage: "Seed",
    roundSizeUsd: 6_500_000,
    valuationUsd: 38_000_000,
    askUsd: 3_000_000,
    ownershipPct: 7.9,
    dateReceived: "2026-05-20",
    source: { kind: "warm_intro", via: "Naomi Pilosof" },
    founders: [
      { name: "Arjun Mehta", role: "Co-founder & CEO", priorCompany: "ex-Stripe" },
      { name: "Lena Hoffmann", role: "Co-founder & CTO", priorCompany: "ex-Metronome" },
    ],
    thesisFitScore: 85,
    status: "new",
    location: "San Francisco, CA",
    memoSnippet:
      "Metering for AI APIs is an exploding need and the team has shipped billing before. High signal inbound.",
    fitVerdict: "strong fit",
  },
  {
    id: "DF-2030",
    company: "Aperture Bio",
    oneLiner: "Lab-in-the-loop protein design with active-learning assays.",
    sector: "Bio / AI",
    stage: "Series A",
    roundSizeUsd: 25_000_000,
    valuationUsd: 150_000_000,
    askUsd: 8_000_000,
    ownershipPct: 5.3,
    dateReceived: "2026-05-12",
    source: { kind: "scout", via: "Dr. Raymond Hsu" },
    founders: [{ name: "Elise Vandermeer", role: "Founder & CEO", priorCompany: "ex-Genentech" }],
    thesisFitScore: 73,
    status: "intro_requested",
    location: "South San Francisco, CA",
    memoSnippet:
      "Wet-lab loop is a real moat, but bio is adjacent to our core thesis. Requested an intro to dig into the data.",
    fitVerdict: "exploratory",
  },
  {
    id: "DF-2029",
    company: "Cartographer",
    oneLiner: "Codebase knowledge graph that keeps docs in sync with merges.",
    sector: "Dev tools",
    stage: "Seed",
    roundSizeUsd: 4_000_000,
    valuationUsd: 26_000_000,
    askUsd: 2_000_000,
    ownershipPct: 7.7,
    dateReceived: "2026-05-17",
    source: { kind: "inbound" },
    founders: [{ name: "Niko Andreou", role: "Founder & CEO", priorCompany: "ex-GitHub" }],
    thesisFitScore: 78,
    status: "new",
    location: "Vancouver, BC",
    memoSnippet:
      "Docs drift is a universal pain for engineering orgs. Knowledge-graph approach is differentiated; distribution is the question.",
    fitVerdict: "promising",
  },
  {
    id: "DF-2028",
    company: "Almanac Capital",
    oneLiner: "Underwriting copilot for small-business SBA lenders.",
    sector: "Fintech",
    stage: "Series A",
    roundSizeUsd: 14_000_000,
    valuationUsd: 78_000_000,
    askUsd: 5_000_000,
    ownershipPct: 6.4,
    dateReceived: "2026-05-15",
    source: { kind: "warm_intro", via: "Dheeraj Pandey" },
    founders: [{ name: "Reuben Castillo", role: "Founder & CEO", priorCompany: "ex-Square" }],
    thesisFitScore: 70,
    status: "reviewing",
    location: "Denver, CO",
    memoSnippet:
      "SBA underwriting is slow and ripe for automation. Regulatory lift is heavy; the team has the right scars for it.",
    fitVerdict: "needs work",
  },
  {
    id: "DF-2027",
    company: "Bastion",
    oneLiner: "Runtime policy enforcement for autonomous agent actions.",
    sector: "Security",
    stage: "Pre-seed",
    roundSizeUsd: 2_500_000,
    valuationUsd: 16_000_000,
    askUsd: 1_200_000,
    ownershipPct: 7.5,
    dateReceived: "2026-05-14",
    source: { kind: "warm_intro", via: "Olivia Chen" },
    founders: [{ name: "Tamar Levin", role: "Co-founder & CEO", priorCompany: "ex-Okta" }],
    thesisFitScore: 86,
    status: "diligence",
    location: "San Francisco, CA",
    memoSnippet:
      "Guardrails for agent actions will be mandatory as agents ship to production. Early, but exactly on our thesis.",
    fitVerdict: "high conviction",
  },
  {
    id: "DF-2026",
    company: "Meridian Freight Cloud",
    oneLiner: "Carrier-network OS unifying TMS, payments, and tracking.",
    sector: "Logistics SaaS",
    stage: "Series B",
    roundSizeUsd: 55_000_000,
    valuationUsd: 310_000_000,
    askUsd: 12_000_000,
    ownershipPct: 3.9,
    dateReceived: "2026-04-28",
    source: { kind: "inbound" },
    founders: [{ name: "Hector Alvarado", role: "Founder & CEO", priorCompany: "ex-Convoy" }],
    thesisFitScore: 52,
    status: "passed",
    location: "Atlanta, GA",
    memoSnippet:
      "Late stage and capital-heavy, outside our entry point. Solid traction, but the round shape is not for us.",
    fitVerdict: "too late",
  },
];
