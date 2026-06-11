"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { SettingCard } from "@/components/settings/setting-card";
import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { Textarea } from "@/components/ui/textarea";
import { extractThesisAction, saveThesis } from "@/lib/thesis/actions";
import { emptyThesisFields } from "@/lib/thesis/schema";
import type { ThesisFields, ThesisRecord, ThesisScope } from "@/lib/thesis/types";
import { ThesisFieldsForm } from "./thesis-fields";
import { ThesisReview } from "./thesis-review";

function hasContent(record: ThesisRecord | null): boolean {
  if (!record) return false;
  if (record.rawThesis.trim()) return true;
  return Object.values(record.fields).some((v) =>
    Array.isArray(v) ? v.length > 0 : v != null && v !== "",
  );
}

// Re-analysis fills only blank fields, so it never clobbers manual edits.
function mergeEmpty(current: ThesisFields, incoming: ThesisFields): ThesisFields {
  const out = { ...current };
  for (const key of Object.keys(incoming) as (keyof ThesisFields)[]) {
    const cur = out[key];
    const isEmpty = Array.isArray(cur) ? cur.length === 0 : cur == null || cur === "";
    if (isEmpty) (out[key] as ThesisFields[keyof ThesisFields]) = incoming[key];
  }
  return out;
}

const PLACEHOLDER =
  "Paste or write your thesis in your own words. We'll structure the details below.";

export function ThesisEditor({
  scope,
  fundId,
  initial,
  canEdit,
}: {
  scope: ThesisScope;
  fundId?: string;
  initial: ThesisRecord | null;
  canEdit: boolean;
}) {
  const router = useRouter();
  const [rawThesis, setRawThesis] = useState(initial?.rawThesis ?? "");
  const [fields, setFields] = useState<ThesisFields>(initial?.fields ?? emptyThesisFields());
  const [uncertain, setUncertain] = useState<string[]>(initial?.uncertainFields ?? []);
  const [error, setError] = useState<string | null>(null);
  const [analyzing, startAnalyze] = useTransition();
  const [saving, startSave] = useTransition();

  if (!canEdit) {
    return (
      <SettingCard title="Investment thesis" description="Only admins can edit this fund's thesis.">
        {hasContent(initial) && initial ? (
          <ThesisReview
            fields={initial.fields}
            rawThesis={initial.rawThesis}
            uncertainFields={initial.uncertainFields}
          />
        ) : (
          <p className="text-sm leading-snug text-black/55">
            No thesis has been captured for this fund yet.
          </p>
        )}
      </SettingCard>
    );
  }

  const baseline = JSON.stringify({
    rawThesis: initial?.rawThesis ?? "",
    fields: initial?.fields ?? emptyThesisFields(),
  });
  const dirty = JSON.stringify({ rawThesis, fields }) !== baseline;

  function reanalyze() {
    if (rawThesis.trim().length < 12) {
      setError("Add a little more to your thesis first, then re-analyze.");
      return;
    }
    setError(null);
    startAnalyze(async () => {
      const result = await extractThesisAction(rawThesis);
      if (result.ok && result.data) {
        const { fields: extracted, uncertainFields } = result.data;
        setFields((prev) => mergeEmpty(prev, extracted));
        setUncertain((prev) => [...new Set([...prev, ...uncertainFields])]);
        toast("Filled in from your thesis");
      } else if (!result.ok) {
        setError(result.error);
        toast(result.error);
      }
    });
  }

  function save() {
    setError(null);
    startSave(async () => {
      const result = await saveThesis({
        scope,
        fundId,
        rawThesis,
        fields,
        uncertainFields: uncertain,
        status: "completed",
      });
      if (result.ok) {
        toast("Thesis saved. Your open deals are rescoring against it.");
        router.refresh();
      } else {
        setError(result.error);
        toast(result.error);
      }
    });
  }

  const description =
    scope === "fund"
      ? "Your fund's thesis. It shapes how VCOS reads and routes deal flow."
      : "Your personal investment thesis.";

  return (
    <div className="flex flex-col gap-6">
      <SettingCard
        title="Investment thesis"
        description={description}
        footer={
          <Button
            type="button"
            variant="secondary"
            onClick={reanalyze}
            loading={analyzing}
            disabled={rawThesis.trim().length < 12}
          >
            Re-analyze with AI
          </Button>
        }
      >
        <Textarea
          label="Your thesis"
          rows={7}
          value={rawThesis}
          onChange={(e) => setRawThesis(e.target.value)}
          placeholder={PLACEHOLDER}
        />
      </SettingCard>

      <SettingCard
        title="Structured details"
        description="Everything is optional. Edit anything the analysis got wrong."
        footer={
          <Button type="button" onClick={save} loading={saving} disabled={!dirty}>
            Save
          </Button>
        }
      >
        <ThesisFieldsForm fields={fields} onChange={setFields} uncertainFields={uncertain} />
        {error ? (
          <div className="mt-4">
            <FormError>{error}</FormError>
          </div>
        ) : null}
      </SettingCard>
    </div>
  );
}
