import { cache } from "react";
import { createClient } from "@/lib/supabase/server";
import { emptyThesisFields } from "./schema";
import type { ThesisFields, ThesisRecord, ThesisStatus } from "./types";

// Stored fields are already normalized; merge over defaults so an older/partial
// row still yields a complete ThesisFields shape.
function toFields(value: unknown): ThesisFields {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return { ...emptyThesisFields(), ...(value as Partial<ThesisFields>) };
  }
  return emptyThesisFields();
}

function uncertainFrom(extraction: unknown): string[] {
  if (extraction && typeof extraction === "object") {
    const u = (extraction as { uncertainFields?: unknown }).uncertainFields;
    if (Array.isArray(u)) return u.filter((x): x is string => typeof x === "string");
  }
  return [];
}

interface ThesisRow {
  raw_thesis: string;
  fields: unknown;
  status: string;
  extraction: unknown;
  updated_at: string;
}

function toRecord(row: ThesisRow): ThesisRecord {
  return {
    rawThesis: row.raw_thesis ?? "",
    fields: toFields(row.fields),
    status: (row.status as ThesisStatus) ?? "draft",
    uncertainFields: uncertainFrom(row.extraction),
    updatedAt: row.updated_at ?? null,
  };
}

const SELECT = "raw_thesis, fields, status, extraction, updated_at";

export const getPersonalThesis = cache(async (): Promise<ThesisRecord | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("theses")
    .select(SELECT)
    .eq("user_id", user.id)
    .maybeSingle();
  return data ? toRecord(data as ThesisRow) : null;
});

// Lightweight check used by the dashboard layout to decide whether to auto-open
// the personal onboarding. null => the user has never started it.
export const getPersonalThesisStatus = cache(async (): Promise<ThesisStatus | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data } = await supabase
    .from("theses")
    .select("status")
    .eq("user_id", user.id)
    .maybeSingle();
  return data ? ((data.status as ThesisStatus) ?? "draft") : null;
});

export async function getFundThesis(fundId: string): Promise<ThesisRecord | null> {
  const supabase = await createClient();
  const { data } = await supabase.from("theses").select(SELECT).eq("fund_id", fundId).maybeSingle();
  return data ? toRecord(data as ThesisRow) : null;
}
