"use client";

import type { SlaPriority } from "@/lib/database.types";
import {
  SLA_PRIORITIES,
  SLA_REGIONS,
  SLA_SCHEMES,
  slaCountsToFix,
  slaDueLabel,
  slaHint,
  type SlaRegion,
} from "@/lib/sla";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { DatePicker } from "@/components/ui/date-picker";

/**
 * The SLA fields of a case form: the level (Shell's P1–P5 or the EV station
 * CAT 1–3), its due time, and for an EV level the region its resolution time
 * depends on. The form owns the values and works out the proposed due time;
 * this only lays the fields out the same way on both case forms.
 */
export function SlaPicker({
  priority,
  due,
  region,
  disabled = false,
  onPriority,
  onDue,
  onRegion,
}: {
  priority: SlaPriority | "";
  due: string;
  region: SlaRegion;
  disabled?: boolean;
  onPriority: (p: SlaPriority | "") => void;
  onDue: (v: string) => void;
  onRegion: (r: SlaRegion) => void;
}) {
  const ev = slaCountsToFix(priority || null);
  const hint = slaHint(priority || null);
  return (
    // grid-cols-1 below sm: a grid with no template sizes its one column to
    // the widest child, and a long SLA option then pushes the form sideways.
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <div>
        <Label htmlFor="sla_priority">SLA (ระดับความเร่งด่วน)</Label>
        <Select
          id="sla_priority"
          value={priority}
          onChange={(e) => onPriority(e.target.value as SlaPriority | "")}
          disabled={disabled}
        >
          <option value="">— ไม่มี SLA —</option>
          {SLA_SCHEMES.map((s) => (
            <optgroup key={s.value} label={s.label}>
              {SLA_PRIORITIES.filter((p) => p.scheme === s.value).map((p) => (
                <option key={p.value} value={p.value}>
                  {p.short} · {p.label}
                  {p.scheme === "shell" ? ` (${p.response})` : ""}
                </option>
              ))}
            </optgroup>
          ))}
        </Select>
      </div>
      <div>
        <Label htmlFor={priority ? "sla_due" : undefined}>
          {slaDueLabel(priority || null)}
        </Label>
        {priority ? (
          <DatePicker
            id="sla_due"
            value={due}
            disabled={disabled}
            onChange={(v) => !disabled && onDue(v)}
          />
        ) : (
          <p className="py-2 text-sm text-muted-foreground">—</p>
        )}
      </div>
      {ev ? (
        <div>
          <Label htmlFor="sla_region">พื้นที่สถานี</Label>
          <Select
            id="sla_region"
            value={region}
            onChange={(e) => onRegion(e.target.value as SlaRegion)}
            disabled={disabled}
          >
            {SLA_REGIONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </Select>
        </div>
      ) : null}
      {hint ? (
        <p className="-mt-1 text-xs text-muted-foreground sm:col-span-2">{hint}</p>
      ) : null}
    </div>
  );
}
