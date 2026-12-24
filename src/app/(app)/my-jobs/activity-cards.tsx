import { CalendarClock, ClipboardCheck, GraduationCap } from "lucide-react";
import { activityDays, activityWhen, assignableLabel, type AssignableType } from "@/lib/activity-types";
import { bangkokDay } from "@/lib/format";
import { Badge } from "@/components/ui/badge";

export type MyActivity = {
  id: string;
  type: AssignableType;
  subject: string;
  body: string | null;
  due_date: string | null;
  end_date: string | null;
};

const ICONS = { meeting: CalendarClock, training: GraduationCap, exam: ClipboardCheck };

/** The meetings, courses and exams the technician has been given, today and ahead. */
export function ActivityCards({ activities }: { activities: MyActivity[] }) {
  if (!activities.length) return null;
  const today = bangkokDay(new Date());
  return (
    <section aria-label="กิจกรรมที่ได้รับมอบหมาย" className="mb-4 space-y-2">
      {activities.map((a) => {
        const Icon = ICONS[a.type];
        const isToday = !!a.due_date && activityDays(a.due_date, a.end_date).includes(today);
        return (
          <div key={a.id} className="flex items-start gap-3 rounded-lg border border-border bg-card p-4 shadow-sm">
            <Icon className="mt-0.5 h-5 w-5 shrink-0 text-primary" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="min-w-0 break-words font-semibold">
                  {assignableLabel(a.type)} · {a.subject}
                </span>
                {isToday ? <Badge tone="success">วันนี้</Badge> : null}
              </div>
              <div className="text-sm text-muted-foreground">{activityWhen(a.due_date, a.end_date)}</div>
              {a.body ? <p className="mt-1 whitespace-pre-line break-words text-sm">{a.body}</p> : null}
            </div>
          </div>
        );
      })}
    </section>
  );
}
