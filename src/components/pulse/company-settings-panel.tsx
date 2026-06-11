"use client";

import { useRouter } from "next/navigation";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SelectField } from "@/components/ui/select-field";
import { TextField } from "@/components/ui/text-field";
import { Textarea } from "@/components/ui/textarea";
import { monoFont } from "@/lib/brand-styles";
import { updatePulseCompanySettings } from "@/lib/pulse/actions";
import type { PulseCompanyWorkspace } from "@/lib/pulse/queries";

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border border-dashed border-black/25">
      <div className="border-b border-dashed border-black/25 px-5 py-3">
        <h2 className="text-sm font-medium text-black">{title}</h2>
      </div>
      <div className="flex flex-col gap-4 px-5 py-4">{children}</div>
    </section>
  );
}

function Helper({ children }: { children: ReactNode }) {
  return <p className="text-xs leading-snug text-black/45">{children}</p>;
}

export function CompanySettingsPanel({ company }: { company: PulseCompanyWorkspace["company"] }) {
  const router = useRouter();
  const [name, setName] = useState(company.name);
  const [domain, setDomain] = useState(company.domain ?? "");
  const [cadence, setCadence] = useState<"monthly" | "quarterly">(company.cadence);
  const [dueDays, setDueDays] = useState(String(company.cadenceDueDays));
  const [founderEmails, setFounderEmails] = useState(company.founderEmails.join("\n"));
  const [rightsNotes, setRightsNotes] = useState(company.rightsNotes ?? "");
  const [status, setStatus] = useState<"active" | "paused" | "exited">(company.status);
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const res = await updatePulseCompanySettings(company.id, {
        name,
        domain: domain.trim() || null,
        cadence,
        cadenceDueDays: Number.parseInt(dueDays, 10) || company.cadenceDueDays,
        founderEmails: founderEmails
          .split("\n")
          .map((e) => e.trim())
          .filter(Boolean),
        rightsNotes: rightsNotes.trim() || null,
        status,
      });
      if (res.ok) {
        toast("Settings saved.");
        router.refresh();
      } else toast.error(res.error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex max-w-2xl flex-col gap-4">
      <Section title="Identity">
        <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} />
        <TextField
          label="Domain"
          value={domain}
          onChange={(e) => setDomain(e.target.value)}
          placeholder="company.com"
        />
      </Section>

      <Section title="Update rhythm">
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Cadence"
            value={cadence}
            onChange={(e) => setCadence(e.target.value as "monthly" | "quarterly")}
            options={[
              { value: "monthly", label: "Monthly" },
              { value: "quarterly", label: "Quarterly" },
            ]}
          />
          <div className="flex items-end gap-2">
            <div className="w-32">
              <TextField
                label="Delivery window"
                type="number"
                min={1}
                max={120}
                value={dueDays}
                onChange={(e) => setDueDays(e.target.value)}
              />
            </div>
            <span
              className="flex h-11 items-center text-[10px] uppercase tracking-[0.2em] text-black/45"
              style={monoFont}
            >
              days
            </span>
          </div>
        </div>
        <Helper>Two missed cycles raise a quiet-company flag.</Helper>
      </Section>

      <Section title="Founder emails">
        <Textarea
          rows={4}
          value={founderEmails}
          onChange={(e) => setFounderEmails(e.target.value)}
          placeholder={"founder@company.com\none address per line"}
        />
        <Helper>Updates from these addresses route here automatically.</Helper>
      </Section>

      <Section title="Information rights">
        <Textarea
          rows={4}
          value={rightsNotes}
          onChange={(e) => setRightsNotes(e.target.value)}
          placeholder="Monthly financials within 30 days, annual budget, board observer..."
        />
        <Helper>Referenced when you draft a nudge. Your words, not a contract.</Helper>
      </Section>

      <Section title="Status">
        <SelectField
          value={status}
          onChange={(e) => setStatus(e.target.value as "active" | "paused" | "exited")}
          options={[
            { value: "active", label: "Active" },
            { value: "paused", label: "Paused" },
            { value: "exited", label: "Exited" },
          ]}
        />
        <Helper>Paused and exited companies keep their history and stop raising flags.</Helper>
      </Section>

      <Button onClick={save} loading={saving} className="self-start">
        Save settings
      </Button>
    </div>
  );
}
