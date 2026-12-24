import webpush, { type PushSubscription as WebPushSubscription } from "web-push";
import { createAdminClient } from "@/lib/supabase/admin";
import { fmtDateTime, fmtTime } from "@/lib/format";
import { SETTLE_ROLES, hasRole } from "@/lib/roles";

/**
 * Web Push to technicians' phones. Server-only: it signs with the VAPID
 * private key and reads subscriptions with the service-role client, because a
 * subscription row is visible to its own user only (migration 0066).
 *
 * Nothing here throws. A notification is a courtesy on top of a save that has
 * already happened, so a push service being slow or a key being missing must
 * never turn a saved job into an error on the dispatcher's screen. Failures
 * are logged and dropped.
 */

export const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "";

/** What the service worker shows. `url` is where a tap on it goes. */
export type PushMessage = {
  title: string;
  body: string;
  url: string;
  /** Same tag replaces the earlier notification instead of stacking. */
  tag?: string;
  /** Stays on screen until dismissed, with a longer buzz (public/sw.js). */
  urgent?: boolean;
};

let configured: boolean | null = null;

function configure(): boolean {
  if (configured !== null) return configured;
  const priv = process.env.VAPID_PRIVATE_KEY ?? "";
  if (!VAPID_PUBLIC_KEY || !priv) {
    console.warn("push: VAPID keys are not set; notifications are off");
    return (configured = false);
  }
  // Apple and Google want a way to reach whoever sends; the site's own
  // address does that without putting anyone's email in their logs.
  const subject =
    process.env.VAPID_SUBJECT || process.env.URL || "https://unicloudcrm.netlify.app";
  try {
    webpush.setVapidDetails(subject, VAPID_PUBLIC_KEY, priv);
    return (configured = true);
  } catch (e) {
    console.error("push: bad VAPID details", e);
    return (configured = false);
  }
}

export function isPushConfigured(): boolean {
  return configure();
}

type SubRow = { id: string; endpoint: string; p256dh: string; auth: string };

/**
 * Keeps a notice under each user's bell (migration 0070). A notice with a tag
 * replaces the user's last one with that tag, unread again.
 */
async function recordNotice(orgId: string, userIds: string[], msg: PushMessage): Promise<void> {
  try {
    const rows = userIds.map((user_id) => ({
      org_id: orgId,
      user_id,
      title: msg.title,
      body: msg.body,
      url: msg.url,
      tag: msg.tag ?? null,
      urgent: !!msg.urgent,
      read_at: null,
      created_at: new Date().toISOString(),
    }));
    const admin = createAdminClient();
    const { error } = msg.tag
      ? await admin.from("notifications").upsert(rows, { onConflict: "user_id,tag" })
      : await admin.from("notifications").insert(rows);
    if (error) throw error;
  } catch (e) {
    console.error("push: could not keep the notice for the bell", e);
  }
}

/**
 * Sends one message to every browser the given users have subscribed, and,
 * given the organization, keeps it under their bell too.
 */
export async function pushToUsers(
  userIds: string[],
  msg: PushMessage,
  opts: {
    /** Seconds the push service keeps it for a phone that is off. */
    ttl?: number;
    /** Keeps it under the bell. Left out for a test push. */
    orgId?: string;
  } = {}
): Promise<number> {
  const ids = [...new Set(userIds.filter(Boolean))];
  if (!ids.length) return 0;
  if (opts.orgId) await recordNotice(opts.orgId, ids, msg);
  if (!configure()) return 0;
  const ttl = opts.ttl ?? 60 * 60 * 24;
  try {
    const admin = createAdminClient();
    const { data, error } = await admin
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth")
      .in("user_id", ids);
    if (error) throw error;
    const subs = (data ?? []) as SubRow[];
    if (!subs.length) return 0;

    const payload = JSON.stringify(msg);
    const results = await Promise.allSettled(
      subs.map((s) =>
        webpush.sendNotification(
          { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } } as WebPushSubscription,
          payload,
          // Kept for a day if the phone is off; a job notice older than that
          // is stale. The timeout keeps a dead push service from holding up
          // the save that triggered it.
          { TTL: ttl, urgency: "high", timeout: 5000 }
        )
      )
    );

    // 404/410: the browser dropped the subscription (app removed, permission
    // revoked). Forget it so it isn't tried again on every save.
    const gone: string[] = [];
    let sent = 0;
    results.forEach((r, i) => {
      if (r.status === "fulfilled") sent++;
      else {
        const code = (r.reason as { statusCode?: number })?.statusCode;
        if (code === 404 || code === 410) gone.push(subs[i].id);
        else console.error("push: send failed", code ?? r.reason);
      }
    });
    if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
    return sent;
  } catch (e) {
    console.error("push: could not send", e);
    return 0;
  }
}

/** The login behind each technician; a roster row with no account is left out. */
async function usersOfTechnicians(orgId: string, technicianIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(technicianIds.filter(Boolean))];
  if (!ids.length) return out;
  try {
    const { data, error } = await createAdminClient()
      .from("technicians")
      .select("id, user_id")
      .eq("org_id", orgId)
      .in("id", ids);
    if (error) throw error;
    for (const t of data ?? []) if (t.user_id) out.set(t.id as string, t.user_id as string);
  } catch (e) {
    console.error("push: could not look up technicians", e);
  }
  return out;
}

/** What a job notice needs to say, read before the job changes or goes. */
export type JobSnapshot = {
  id: string;
  number: number | null;
  report_no: string | null;
  title: string;
  scheduled_start: string | null;
  site: string | null;
  /** The lead technician, named in what a helper is told. */
  lead: string | null;
  /** The job is marked ด่วน, and its notices say so. */
  urgent: boolean;
};

type Named = { name: string | null; nickname: string | null };
const one = <T,>(v: T | T[] | null | undefined): T | null => (Array.isArray(v) ? v[0] ?? null : v ?? null);

export async function loadJobSnapshot(orgId: string, id: string): Promise<JobSnapshot | null> {
  if (!configure()) return null;
  try {
    const { data, error } = await createAdminClient()
      .from("work_orders")
      .select("id, number, report_no, title, priority, scheduled_start, sites(name), technicians(name, nickname)")
      .eq("org_id", orgId)
      .eq("id", id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return null;
    const site = one(data.sites as unknown as { name: string | null } | null);
    const lead = one(data.technicians as unknown as Named | null);
    return {
      id: data.id as string,
      number: data.number as number | null,
      report_no: data.report_no as string | null,
      title: data.title as string,
      scheduled_start: data.scheduled_start as string | null,
      site: site?.name ?? null,
      lead: lead ? lead.nickname || lead.name : null,
      urgent: data.priority === "urgent",
    };
  } catch (e) {
    console.error("push: could not read the job", e);
    return null;
  }
}

/**
 * assigned      the job is now theirs (for a helper: they are on its crew)
 * rescheduled   their job's appointment moved
 * made_urgent   their job was marked ด่วน after it was given to them
 * cancelled     their job was called off
 * removed       their job went to someone else
 * crew_removed  a helper was taken off the job's crew
 * deleted       their job was deleted outright (it has no page to open)
 */
export type JobNoticeKind =
  | "assigned"
  | "rescheduled"
  | "made_urgent"
  | "cancelled"
  | "removed"
  | "crew_removed"
  | "deleted";

/**
 * Who to tell what. `helper`: they are on the job's crew, not its lead. Their
 * notice names the lead, and opens the job to look at (load-work-order.ts).
 * Someone no longer on the job is sent to งานของฉัน: it would refuse them.
 */
export type JobNotice = { kind: JobNoticeKind; technicianId: string | null; helper?: boolean };

const code = (j: JobSnapshot) =>
  j.report_no?.trim() || (j.number == null ? "ใบสั่งงาน" : `WO-${String(j.number).padStart(4, "0")}`);

function jobMessage(kind: JobNoticeKind, j: JobSnapshot, helper: boolean): PushMessage {
  const when = j.scheduled_start
    ? `เข้าเวลา ${fmtDateTime(j.scheduled_start)}`
    : "ยังไม่กำหนดเวลาเข้า";
  const what = [j.title, j.site].filter(Boolean).join(" · ");
  const lead = helper && j.lead ? `\nหัวหน้างาน ${j.lead}` : "";
  const url = `/work-orders/${j.id}`;
  const tag = `wo-${j.id}`;
  // A job marked ด่วน says so up front when it lands or moves. That it is off
  // or gone is not urgent news, so those notices stay as they are.
  const hot = j.urgent ? "ด่วน! " : "";
  const urgent = j.urgent || undefined;
  switch (kind) {
    case "assigned":
      return {
        title: `${hot}ใหม่${helper ? " (ผู้ช่วย)" : ""} ${code(j)}`,
        body: `${what}\n${when}${lead}`,
        url,
        tag,
        urgent,
      };
    case "rescheduled":
      return {
        title: `${hot}เลื่อนนัด ${code(j)}`,
        body: `${what}\n${j.scheduled_start ? `นัดใหม่ ${fmtDateTime(j.scheduled_start)}` : "ยกเลิกวันนัดเดิม ยังไม่กำหนดวันใหม่"}${lead}`,
        url,
        tag,
        urgent,
      };
    case "made_urgent":
      return {
        title: `ด่วน! ${code(j)}`,
        body: `${what}\nงานนี้เปลี่ยนเป็นงานด่วน\n${when}${lead}`,
        url,
        tag,
        urgent: true,
      };
    case "cancelled":
      return { title: `ยกเลิกงาน ${code(j)}`, body: `${what}\nงานนี้ถูกยกเลิกแล้ว${lead}`, url, tag };
    case "removed":
      return {
        title: `งานถูกย้าย ${code(j)}`,
        body: `${what}\nงานนี้ย้ายไปให้ช่างคนอื่นแล้ว`,
        url: "/my-jobs",
        tag,
      };
    case "crew_removed":
      return {
        title: `ถอดออกจากทีม ${code(j)}`,
        body: `${what}\nคุณไม่ได้อยู่ในทีมของงานนี้แล้ว`,
        url: "/my-jobs",
        tag,
      };
    case "deleted":
      return { title: `ยกเลิกงาน ${code(j)}`, body: `${what}\nงานนี้ถูกลบออกแล้ว${lead}`, url: "/my-jobs", tag };
  }
}

/**
 * Tells the technicians named about a job. The acting user is left out: a
 * technician who cancels their own job does not need their phone to tell them.
 * One lookup for everyone, then one send per distinct message, so a crew of
 * five costs about what one technician does.
 */
export async function notifyJob(
  orgId: string,
  notices: JobNotice[],
  job: JobSnapshot | null,
  actorUserId: string
): Promise<void> {
  const wanted = notices.filter((n) => n.technicianId);
  if (!job || !wanted.length || !configure()) return;
  const users = await usersOfTechnicians(
    orgId,
    wanted.map((n) => n.technicianId as string)
  );
  const groups = new Map<string, { kind: JobNoticeKind; helper: boolean; users: string[] }>();
  for (const n of wanted) {
    const user = users.get(n.technicianId as string);
    if (!user || user === actorUserId) continue;
    const key = `${n.kind}:${n.helper ? 1 : 0}`;
    const g = groups.get(key) ?? { kind: n.kind, helper: !!n.helper, users: [] };
    g.users.push(user);
    groups.set(key, g);
  }
  await Promise.allSettled(
    [...groups.values()].map((g) => pushToUsers(g.users, jobMessage(g.kind, job, g.helper), { orgId }))
  );
}

/**
 * Who hears that a technician declined a job: whoever raised it, or, when
 * nobody owns it (or the owner is the one declining), the dispatchers and
 * admins. Never the technician who declined.
 */
async function declineRecipients(orgId: string, ownerId: string | null, actorUserId: string) {
  if (ownerId && ownerId !== actorUserId) return [ownerId];
  try {
    const { data, error } = await createAdminClient()
      .from("organization_members")
      .select("user_id, role, app_roles")
      .eq("org_id", orgId);
    if (error) throw error;
    return (data ?? [])
      .filter((m) => {
        const roles = (m.app_roles as string[] | null) ?? [];
        return m.role === "owner" || m.role === "admin" || roles.includes("Dispatcher");
      })
      .map((m) => m.user_id as string)
      .filter((u) => u !== actorUserId);
  } catch (e) {
    console.error("push: could not look up dispatchers", e);
    return [];
  }
}

/** Tells the dispatcher a technician declined a job, and why. */
export async function notifyDeclined(
  orgId: string,
  job: JobSnapshot | null,
  ownerId: string | null,
  technicianName: string,
  reason: string,
  actorUserId: string
): Promise<void> {
  if (!job || !configure()) return;
  const users = await declineRecipients(orgId, ownerId, actorUserId);
  if (!users.length) return;
  const what = [job.title, job.site].filter(Boolean).join(" · ");
  await pushToUsers(users, {
    title: `${job.urgent ? "ด่วน! " : ""}ช่างปฏิเสธงาน ${code(job)}`,
    body: `${what}\n${technicianName}: ${reason}\nต้องมอบหมายช่างใหม่`,
    url: `/work-orders/${job.id}`,
    tag: `wo-${job.id}-declined`,
    urgent: job.urgent || undefined,
  }, { orgId });
}

/**
 * Tells the admins and dispatchers a technician has closed a job and it waits
 * at ตรวจสอบ for them to sign it off: they are the ones who can move it on.
 */
export async function notifyReview(
  orgId: string,
  job: JobSnapshot | null,
  actorUserId: string
): Promise<void> {
  if (!job) return;
  let users: string[] = [];
  try {
    const { data, error } = await createAdminClient()
      .from("organization_members")
      .select("user_id, role, app_roles")
      .eq("org_id", orgId);
    if (error) throw error;
    users = (data ?? [])
      .filter((m) => {
        const roles = (m.app_roles as string[] | null) ?? [];
        return (
          m.role === "owner" ||
          m.role === "admin" ||
          roles.includes("admin") ||
          roles.includes("Dispatcher")
        );
      })
      .map((m) => m.user_id as string)
      .filter((u) => u !== actorUserId);
  } catch (e) {
    console.error("push: could not look up approvers", e);
    return;
  }
  if (!users.length) return;
  const what = [job.title, job.site].filter(Boolean).join(" · ");
  const by = job.lead ? `\nช่าง: ${job.lead}` : "";
  await pushToUsers(users, {
    title: `ช่างปิดงานแล้ว รอตรวจสอบ ${code(job)}`,
    body: `${what}${by}\nตรวจแล้วเปลี่ยนสถานะเป็นเสร็จสิ้น`,
    url: `/work-orders/${job.id}`,
    tag: `wo-${job.id}-review`,
  }, { orgId });
}

/**
 * Tells Accounting a case has been closed with a repair charge and waits at
 * วางบิล for them to collect and mark ชำระแล้ว.
 */
export async function notifyBilling(
  orgId: string,
  caseId: string,
  actorUserId: string
): Promise<void> {
  try {
    const admin = createAdminClient();
    const [members, found] = await Promise.all([
      admin.from("organization_members").select("user_id, app_roles").eq("org_id", orgId),
      admin
        .from("cases")
        .select("code, subject, companies(name), sites(name)")
        .eq("org_id", orgId)
        .eq("id", caseId)
        .maybeSingle(),
    ]);
    if (members.error) throw members.error;
    if (found.error) throw found.error;
    const c = found.data;
    if (!c) return;
    const users = (members.data ?? [])
      .filter((m) => hasRole(m.app_roles as string[] | null, ...SETTLE_ROLES))
      .map((m) => m.user_id as string)
      .filter((u) => u !== actorUserId);
    if (!users.length) return;
    const nameOf = (v: unknown) =>
      one(v as { name: string | null } | { name: string | null }[] | null)?.name ?? null;
    const where = [nameOf(c.companies), nameOf(c.sites)].filter(Boolean).join(" · ");
    await pushToUsers(users, {
      title: `เคสรอวางบิล ${(c.code as string | null) ?? ""}`.trim(),
      body: [c.subject as string, where, "ชำระแล้วให้เปลี่ยนสถานะเป็นชำระแล้ว"]
        .filter(Boolean)
        .join("\n"),
      url: `/cases/${caseId}`,
      tag: `case-${caseId}-billing`,
    }, { orgId });
  } catch (e) {
    console.error("push: could not tell accounting about a billed case", e);
  }
}

/** A site-duty as its notices tell it. */
export type DutyNotice = { id: string; projectCode: string; site: string | null; when: string };

/**
 * Tells technicians they were taken for a project site, that its days or place
 * changed, or that they are off it and their queue is open again. All three
 * open งานของฉัน, where the duty and its map are.
 */
export async function notifySiteDuty(
  orgId: string,
  kind: "assigned" | "changed" | "released",
  technicianIds: string[],
  duty: DutyNotice,
  actorUserId: string
): Promise<void> {
  if (!technicianIds.length) return;
  const users = [...(await usersOfTechnicians(orgId, technicianIds)).values()].filter((u) => u !== actorUserId);
  if (!users.length) return;
  const title = {
    assigned: "มอบหมาย Site-Duty",
    changed: "เปลี่ยนแปลง Site-Duty",
    released: "ยกเลิก Site-Duty",
  }[kind];
  const what = [`โครงการ ${duty.projectCode}`, duty.site].filter(Boolean).join(" · ");
  await pushToUsers(
    users,
    {
      title: `${title} ${duty.projectCode}`,
      body: `${what}\n${duty.when}${kind === "released" ? "\nคุณไม่ได้อยู่ใน Site-Duty นี้แล้ว" : ""}`,
      url: "/my-jobs",
      tag: `site-duty-${duty.id}`,
    },
    { orgId }
  );
}

/** A meeting, course or exam as its notices tell it. */
export type ActivityNotice = { id: string; what: string; subject: string; when: string };

/**
 * Tells technicians they were given a meeting, a course or an exam, that it
 * changed, or that they are off it. Opens งานของฉัน: the activities page is
 * not a technician's to open.
 */
export async function notifyActivity(
  orgId: string,
  kind: "assigned" | "changed" | "released",
  technicianIds: string[],
  activity: ActivityNotice,
  actorUserId: string
): Promise<void> {
  if (!technicianIds.length) return;
  const users = [...(await usersOfTechnicians(orgId, technicianIds)).values()].filter((u) => u !== actorUserId);
  if (!users.length) return;
  const title = { assigned: "มอบหมาย", changed: "เปลี่ยนแปลง", released: "ยกเลิก" }[kind];
  await pushToUsers(
    users,
    {
      title: `${title}${activity.what}`,
      body: `${activity.subject}\n${activity.when}${kind === "released" ? "\nคุณไม่ต้องเข้าร่วมรายการนี้แล้ว" : ""}`,
      url: "/my-jobs",
      tag: `activity-${activity.id}`,
    },
    { orgId }
  );
}

/** How long before a job's เวลาไป its technicians are reminded, largest first. */
export const REMINDER_MINUTES = [15, 10, 5] as const;

/**
 * Kept in work_order_reminders.minutes_before for the one notice that tells the
 * dispatcher a job's technician has not accepted it; the reminders keep 15/10/5.
 */
const UNACCEPTED_MARK = 0;

/** Jobs not started, not stopped and not over: the ones a reminder is for. */
const REMINDABLE = ["new", "scheduled"];

type ReminderJob = {
  id: string;
  number: number | null;
  report_no: string | null;
  title: string;
  priority: string;
  scheduled_start: string;
  technician_id: string | null;
  accepted_at: string | null;
  org_id: string;
  owner_id: string | null;
  sites: { name: string | null } | { name: string | null }[] | null;
  technicians: Named | Named[] | null;
  work_order_technicians: { technician_id: string }[] | null;
};

/**
 * Reminds technicians that a job is about to start: 15, 10 and 5 minutes
 * before its เวลาไป, the lead and every helper on its crew. Run once a minute
 * (src/app/api/cron/job-reminders, called by netlify/functions).
 *
 * Only the reminder due now is sent. A job given out 7 minutes before it
 * starts reminds once at 10 and once at 5, not three times at once; one whose
 * time has passed is not reminded at all. Each reminder is claimed in
 * work_order_reminders before it is sent, so two runs in the same minute send
 * it once.
 *
 * Returns how many reminders went to at least one phone.
 */
export async function sendJobReminders(now = new Date()): Promise<{ due: number; sent: number }> {
  if (!configure()) return { due: 0, sent: 0 };
  const admin = createAdminClient();
  const until = new Date(now.getTime() + REMINDER_MINUTES[0] * 60_000);
  const { data, error } = await admin
    .from("work_orders")
    .select(
      "id, org_id, owner_id, number, report_no, title, priority, scheduled_start, technician_id, accepted_at, " +
        "sites(name), technicians(name, nickname), work_order_technicians(technician_id)"
    )
    .in("status", REMINDABLE)
    .gt("scheduled_start", now.toISOString())
    .lte("scheduled_start", until.toISOString());
  if (error) {
    console.error("push: could not read jobs to remind", error);
    return { due: 0, sent: 0 };
  }

  let due = 0;
  let sent = 0;
  for (const j of (data ?? []) as unknown as ReminderJob[]) {
    const left = Math.ceil((new Date(j.scheduled_start).getTime() - now.getTime()) / 60_000);
    // The tightest mark the job is inside: 12 minutes left is the 15 reminder.
    const mark = [...REMINDER_MINUTES].reverse().find((m) => left <= m);
    if (!mark) continue;

    const crew = (j.work_order_technicians ?? []).map((c) => c.technician_id);
    const helpers = helpersOfJob(crew, j.technician_id);
    if (!j.technician_id && !helpers.length) continue;

    // Claim it; whoever's insert lands sends it, a second run finds it taken.
    const claim = async (minutes: number) => {
      const { data: claimed, error: cErr } = await admin
        .from("work_order_reminders")
        .upsert(
          { work_order_id: j.id, scheduled_start: j.scheduled_start, minutes_before: minutes },
          { onConflict: "work_order_id,scheduled_start,minutes_before", ignoreDuplicates: true }
        )
        .select("id");
      if (cErr) console.error("push: could not claim a reminder", cErr);
      return !cErr && !!claimed?.length;
    };

    const site = one(j.sites);
    const lead = one(j.technicians);
    const snap: JobSnapshot = {
      id: j.id,
      number: j.number,
      report_no: j.report_no,
      title: j.title,
      scheduled_start: j.scheduled_start,
      site: site?.name ?? null,
      lead: lead ? lead.nickname || lead.name : null,
      urgent: j.priority === "urgent",
    };

    // Not accepted by now: whoever gave the job out hears it once, with the
    // first reminder, while there is still time to find someone else.
    if (j.technician_id && !j.accepted_at && (await claim(UNACCEPTED_MARK))) {
      await notifyUnaccepted(j.org_id, j.owner_id, snap, left);
    }

    if (!(await claim(mark))) continue;
    due++;

    const ids = [j.technician_id, ...helpers].filter(Boolean) as string[];
    const users = await usersOfTechniciansAnyOrg(ids);
    const leadUser = j.technician_id ? users.get(j.technician_id) : undefined;
    const helperUsers = helpers
      .map((t) => users.get(t))
      .filter((u): u is string => !!u && u !== leadUser);
    // A reminder past its time is no use: the push service drops it then.
    const ttl = Math.max(60, left * 60);
    const results = await Promise.all([
      leadUser
        ? pushToUsers([leadUser], reminderMessage(snap, left, mark, false, !j.accepted_at), { ttl, orgId: j.org_id })
        : 0,
      helperUsers.length
        ? pushToUsers(helperUsers, reminderMessage(snap, left, mark, true, false), { ttl, orgId: j.org_id })
        : 0,
    ]);
    if (results.some((n) => n > 0)) sent++;
  }
  return { due, sent };
}

const helpersOfJob = (crew: string[], lead: string | null) =>
  [...new Set(crew)].filter((t) => t && t !== lead);

/** usersOfTechnicians, for a run that is not inside any one organization. */
async function usersOfTechniciansAnyOrg(technicianIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!technicianIds.length) return out;
  try {
    const { data, error } = await createAdminClient()
      .from("technicians")
      .select("id, user_id")
      .in("id", [...new Set(technicianIds)]);
    if (error) throw error;
    for (const t of data ?? []) if (t.user_id) out.set(t.id as string, t.user_id as string);
  } catch (e) {
    console.error("push: could not look up technicians", e);
  }
  return out;
}

function reminderMessage(
  j: JobSnapshot,
  left: number,
  mark: number,
  helper: boolean,
  notAccepted: boolean
): PushMessage {
  const what = [j.title, j.site].filter(Boolean).join(" · ");
  const lead = helper && j.lead ? `\nหัวหน้างาน ${j.lead}` : "";
  const ask = notAccepted ? "\nยังไม่ได้กดรับงาน" : "";
  return {
    title: `${j.urgent ? "ด่วน! " : ""}อีก ${left} นาที ถึงเวลานัด ${code(j)}`,
    body: `${what}\nเข้าเวลา ${fmtTime(j.scheduled_start)}${lead}${ask}`,
    url: `/work-orders/${j.id}`,
    // One reminder replaces the one before it, and still buzzes.
    tag: `wo-${j.id}-remind`,
    // The last one stays on screen until the technician sees it.
    urgent: mark === REMINDER_MINUTES[REMINDER_MINUTES.length - 1] || j.urgent || undefined,
  };
}

/**
 * Tells whoever gave a job out that its technician has not pressed รับงาน and
 * it starts in `left` minutes. Same people as a decline: the job's owner, or
 * the dispatchers and admins when nobody owns it.
 */
async function notifyUnaccepted(orgId: string, ownerId: string | null, j: JobSnapshot, left: number) {
  const users = await declineRecipients(orgId, ownerId, "");
  if (!users.length) return;
  const what = [j.title, j.site].filter(Boolean).join(" · ");
  await pushToUsers(
    users,
    {
      title: `ช่างยังไม่รับงาน ${code(j)}`,
      body: `${what}\nเข้าเวลา ${fmtTime(j.scheduled_start)} (อีก ${left} นาที)${j.lead ? `\nช่าง ${j.lead}` : ""}\nโทรตามช่างหรือมอบหมายใหม่`,
      url: `/work-orders/${j.id}`,
      tag: `wo-${j.id}-unaccepted`,
      urgent: true,
    },
    { ttl: Math.max(60, left * 60), orgId }
  );
}
