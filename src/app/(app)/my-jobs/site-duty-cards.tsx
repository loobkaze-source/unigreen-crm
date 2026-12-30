import { Construction, Navigation } from "lucide-react";
import { bangkokDay } from "@/lib/format";
import { staysLabel, type Stay } from "@/lib/site-duty";
import { SiteName } from "@/components/app/site-name";
import { Badge } from "@/components/ui/badge";

export type MyDuty = {
  id: string;
  project_code: string;
  map_url: string;
  notes: string | null;
  sites: { name: string; address: string | null } | null;
  /** The reader's own stays, now and ahead. */
  site_duty_technicians: Stay[];
};

/** The project sites the technician has been taken for, now and ahead. */
export function SiteDutyCards({ duties }: { duties: MyDuty[] }) {
  if (!duties.length) return null;
  const today = bangkokDay(new Date());
  const first = (d: MyDuty) => d.site_duty_technicians.reduce((m, s) => (s.start_date < m ? s.start_date : m), "9999");
  const sorted = [...duties].sort((a, b) => first(a).localeCompare(first(b)));
  return (
    <section aria-label="Site-Duty" className="mb-4 space-y-2">
      {sorted.map((d) => (
        <div
          key={d.id}
          className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card p-4 shadow-sm"
        >
          <Construction className="h-5 w-5 shrink-0 text-primary" />
          <div className="min-w-0 flex-1 basis-48">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="break-words font-semibold">Site-Duty {d.project_code}</span>
              <Badge tone={first(d) <= today ? "success" : "info"}>
                {first(d) <= today ? "อยู่ระหว่างปฏิบัติงาน" : "กำลังจะถึง"}
              </Badge>
            </div>
            {d.sites ? (
              <div className="text-sm">
                <SiteName stored={d.sites.name} />
              </div>
            ) : null}
            <div className="text-sm text-muted-foreground">เข้า–ออก {staysLabel(d.site_duty_technicians)}</div>
            {d.sites?.address ? (
              <div className="break-words text-xs text-muted-foreground">{d.sites.address}</div>
            ) : null}
            {d.notes ? <p className="mt-1 whitespace-pre-line break-words text-sm">{d.notes}</p> : null}
          </div>
          <a
            href={d.map_url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-(--control-h) shrink-0 items-center gap-2 rounded-md border border-border px-3 text-sm font-medium transition-colors hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Navigation className="h-4 w-4" /> นำทาง
          </a>
        </div>
      ))}
    </section>
  );
}
