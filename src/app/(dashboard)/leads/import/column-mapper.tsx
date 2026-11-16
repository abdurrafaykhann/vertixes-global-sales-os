"use client";

import { IMPORT_FIELDS } from "@/lib/csv-import/fields";

export function ColumnMapper({
  headers,
  mapping,
  onChange,
}: {
  headers: string[];
  mapping: Record<string, string>;
  onChange: (next: Record<string, string>) => void;
}) {
  const groups = ["Company", "Contact", "Lead"] as const;

  function setField(key: string, value: string) {
    const next = { ...mapping };
    if (value) next[key] = value;
    else delete next[key];
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-5">
      {groups.map((group) => (
        <div key={group}>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-muted mb-2">{group}</h3>
          <div className="grid grid-cols-2 gap-3">
            {IMPORT_FIELDS.filter((f) => f.group === group).map((field) => (
              <label key={field.key} className="flex flex-col gap-1 text-xs">
                <span className="text-muted">
                  {field.label}
                  {field.required && <span className="text-danger"> *</span>}
                </span>
                <select
                  value={mapping[field.key] ?? ""}
                  onChange={(e) => setField(field.key, e.target.value)}
                  className="rounded-md border border-border-strong bg-surface px-2.5 py-1.5 text-sm"
                >
                  <option value="">— Not mapped —</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
