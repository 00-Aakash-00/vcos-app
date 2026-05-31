"use client";

import { monoFont } from "@/lib/brand-styles";

export interface SettingsTab {
  id: string;
  label: string;
}

interface SettingsHeaderProps {
  title: string;
  subtitle: string;
  tabs: SettingsTab[];
  active: string;
  onChange: (id: string) => void;
}

// Settings page header: mono eyebrow, editorial title, subtitle, and a tab strip
// that sits on the dashed bottom divider with a black active underline.
export function SettingsHeader({ title, subtitle, tabs, active, onChange }: SettingsHeaderProps) {
  return (
    <div className="border-black/25 border-b border-dashed px-6 pt-8 md:px-8">
      <span className="text-[10px] uppercase tracking-[0.25em] text-black/45" style={monoFont}>
        VCOS / Settings
      </span>
      <h1 className="mt-2 text-3xl font-medium tracking-tight text-black md:text-4xl">{title}</h1>
      <p className="mt-1.5 max-w-xl text-sm leading-snug text-black/55">{subtitle}</p>

      <div className="mt-7 flex gap-6 overflow-x-auto">
        {tabs.map((tab) => {
          const isActive = tab.id === active;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              aria-current={isActive ? "page" : undefined}
              className={`relative whitespace-nowrap pb-3 text-[11px] uppercase tracking-[0.2em] outline-none transition-colors ${
                isActive ? "text-black" : "text-black/40 hover:text-black/70"
              }`}
              style={monoFont}
            >
              {tab.label}
              {isActive ? (
                <span className="absolute inset-x-0 -bottom-px h-0.5 bg-black" aria-hidden="true" />
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}
