"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { SlaPriority, WorkOrder } from "@/lib/database.types";
import { woPriorityForSla } from "@/lib/sla";
import { useNow } from "@/lib/use-now";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { Textarea } from "@/components/ui/textarea";
import { Modal, ModalFooter } from "@/components/ui/modal";
import { Chip } from "@/components/ui/chip";
import { DatePicker } from "@/components/ui/date-picker";
import { SERVICE_BOARDS } from "@/lib/departments";
import { isoToBangkokInput } from "@/lib/format";
import {
  DEFAULT_WO_TYPE,
  WO_BILLING,
  WO_JOB_CLASS,
  WO_PRIORITIES,
  WO_STATUSES,
  woTypeOptions,
} from "./constants";
import { saveWorkOrder } from "./actions";
import { loadWorkOrderAssets } from "./form-options";

export type Option = { id: string; name: string };
/** A ทีมช่าง and its active technicians, the leader among them. */
export type TeamOption = {
  id: string;
  name: string;
  leader_id: string | null;
  members: Option[];
};
/** Marks a team among the technicians in the one picker that offers both. */
const TEAM = "team:";
/** The team's leader, if it has one who is still working in it. */
const leaderOf = (t: TeamOption) => t.members.find((m) => m.id === t.leader_id) ?? null;
export type ContactOption = { id: string; name: string; company_id: string | null };
/** A service contract, plus what the work-order form fills in from it. */
export type ContractOption = {
  id: string;
  name: string;
  title: string;
  company_id: string | null;
  site_id: string | null;
  board_key: string | null;
};

/**
 * The form as the contract would fill it in: whose it is and which site it
 * covers. Not what the job is — a contract's own title ("Solar PM 5Y
 * 5 ปี — …") is a poor name for a single visit.
 */
function withContract(
  f: typeof blank,
  c: ContractOption,
  sites: SiteOption[]
): typeof blank {
  const site = sites.find((x) => x.id === c.site_id) ?? null;
  const site_id = site?.id ?? "";
  const sameSite = site_id === f.site_id;
  return {
    ...f,
    contract_id: c.id,
    case_id: "",
    company_id: c.company_id || site?.company_id || f.company_id,
    site_id,
    asset_ids: sameSite ? f.asset_ids : [],
    site_address: sameSite ? f.site_address : site?.address ?? "",
    site_map_url: sameSite ? f.site_map_url : site?.map_url ?? "",
    board_key: f.board_key || c.board_key || "",
  };
}

/** A case, plus everything the work-order form fills in from it. */
export type CaseOption = {
  id: string;
  name: string;
  company_id: string | null;
  site_id: string | null;
  contact_id: string | null;
  subject: string;
  note: string;
  /** The machines the case was opened about. */
  asset_ids: string[];
  /** The case's job type, when it is one of WO_TYPES. */
  type: string | null;
  /** The case's SLA, which sets where a new job's priority starts. */
  sla_priority: SlaPriority | null;
  sla_due_at: string | null;
  /** When its SLA clock stopped (slaStop), or null while it runs. */
  sla_stopped_at: string | null;
};
export type SiteOption = {
  id: string;
  name: string;
  company_id: string | null;
  address: string | null;
  map_url: string | null;
};
export type AssetOption = { id: string; name: string; site_id: string | null };

const blank = {
  title: "",
  type: DEFAULT_WO_TYPE,
  status: "new",
  priority: "normal",
  job_classes: [] as string[],
  billing: "",
  board_key: "",
  case_id: "",
  contract_id: "",
  visit_id: "",
  asset_ids: [] as string[],
  technician_id: "",
  team_id: "",
  company_id: "",
  site_id: "",
  contact_id: "",
  scheduled_start: "",
  scheduled_end: "",
  site_address: "",
  site_map_url: "",
  description: "",
};

/**
 * The form as the case would fill it in.
 *
 * A case already answers what the top of this form asks — the customer, the
 * site, the contact, the machines with the fault — so both the picker and an
 * arrival from /cases go through here rather than filling in their own idea of
 * what a case means.
 *
 * The typed fields are only filled when empty: a title already written is the
 * reason this was opened, and is not worth overwriting with the case's.
 */
function withCase(
  f: typeof blank,
  c: CaseOption,
  sites: SiteOption[],
  contacts: ContactOption[]
): typeof blank {
  const site = sites.find((x) => x.id === c.site_id) ?? null;
  const company_id = c.company_id || site?.company_id || f.company_id;
  const ofCompany = (x?: { company_id: string | null }) => x?.company_id === company_id;
  // Keep what is already chosen only where the case does not say otherwise and
  // the choice still belongs to the case's customer.
  const site_id = site?.id ?? (ofCompany(sites.find((x) => x.id === f.site_id)) ? f.site_id : "");
  const sameSite = site_id === f.site_id;
  return {
    ...f,
    case_id: c.id,
    contract_id: "",
    company_id,
    site_id,
    contact_id:
      c.contact_id || (ofCompany(contacts.find((x) => x.id === f.contact_id)) ? f.contact_id : ""),
    asset_ids: c.asset_ids.length ? c.asset_ids : sameSite ? f.asset_ids : [],
    site_address: sameSite ? f.site_address : site?.address ?? "",
    site_map_url: sameSite ? f.site_map_url : site?.map_url ?? "",
    title: f.title || c.subject,
    description: f.description || c.note,
    // The case was opened knowing which system it is about; the job is on
    // the same one.
    type: c.type || f.type,
    // How urgent the job is follows from the case's SLA and the time left on
    // it; a case with none leaves the priority as it was.
    priority: woPriorityForSla(c, c.sla_stopped_at, Date.now())?.priority ?? f.priority,
  };
}

export function WorkOrderModal({
  open,
  onClose,
  editing,
  technicians,
  companies,
  contacts,
  sites,
  cases,
  contracts,
  teams,
  initialCaseId = null,
  initialVisit = null,
  assetIds = [],
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  editing: WorkOrder | null;
  technicians: Option[];
  companies: Option[];
  contacts: ContactOption[];
  sites: SiteOption[];
  cases: CaseOption[];
  contracts: ContractOption[];
  teams: TeamOption[];
  /** Opened from a case: start a new work order already filled in from it. */
  initialCaseId?: string | null;
  /** Opened from a contract's round: the round this job will serve. */
  initialVisit?: { id: string; seq: number; due_date: string; contract_id: string } | null;
  /** The editing WO's current linked asset ids (empty when creating). */
  assetIds?: string[];
  onSaved: () => void;
}) {
  const caseArrivedFrom = useMemo(
    () => (initialCaseId ? cases.find((c) => c.id === initialCaseId) ?? null : null),
    [initialCaseId, cases]
  );
  /**
   * A round of a contract, raised from the contract page. Preventive and billed
   * to the contract by definition — the round exists because the contract
   * schedules it, which is the one thing a link can fairly say for itself.
   */
  const visitArrivedFrom = useMemo(() => {
    if (!initialVisit) return null;
    const c = contracts.find((x) => x.id === initialVisit.contract_id);
    if (!c) return null;
    return {
      ...withContract(blank, c, sites),
      visit_id: initialVisit.id,
      title: `เข้าบริการรอบที่ ${initialVisit.seq}`,
      job_classes: ["PM"],
      billing: "contract",
      scheduled_start: `${initialVisit.due_date}T09:00`,
    };
  }, [initialVisit, contracts, sites]);

  const buildForm = () =>
    editing
      ? {
          title: editing.title,
          type: editing.type,
          status: editing.status,
          priority: editing.priority,
          job_classes: editing.job_classes ?? [],
          billing: editing.billing || "",
          board_key: editing.board_key || "",
          case_id: editing.case_id || "",
          contract_id: editing.contract_id || "",
          // An existing job is not being raised for a round; if it serves
          // one, that round already points at it.
          visit_id: "",
          asset_ids: assetIds,
          technician_id: editing.technician_id || "",
          // A team whose leader turned the job down no longer has it.
          team_id: (editing.technician_id && editing.team_id) || "",
          company_id: editing.company_id || "",
          site_id: editing.site_id || "",
          contact_id: editing.contact_id || "",
          scheduled_start: isoToBangkokInput(editing.scheduled_start),
          scheduled_end: isoToBangkokInput(editing.scheduled_end),
          site_address: editing.site_address || "",
          site_map_url: editing.site_map_url || "",
          description: editing.description || "",
        }
      : caseArrivedFrom
        ? withCase(blank, caseArrivedFrom, sites, contacts)
        : (visitArrivedFrom ?? blank);
  const sourceFor = () =>
    open && (editing?.contract_id || initialVisit) ? "contract" : "case";

  const [form, setForm] = useState(() => (open ? buildForm() : blank));
  const now = useNow();
  // What the chosen case's SLA suggests for the priority, shown under it.
  const slaHint = useMemo(() => {
    const c = form.case_id ? cases.find((x) => x.id === form.case_id) : null;
    return c && now !== null ? woPriorityForSla(c, c.sla_stopped_at, now) : null;
  }, [cases, form.case_id, now]);
  const [source, setSource] = useState<"case" | "contract">(sourceFor);
  const [error, setError] = useState<string | null>(null);
  const [teamError, setTeamError] = useState<string | null>(null);
  const [assetQuery, setAssetQuery] = useState("");
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  // Build the form at the moment of opening — state adjusted during render
  // (not in an effect) so the fresh form paints on the very first open frame.
  // Keying on the open transition alone also means a background
  // router.refresh() can no longer wipe what the user is typing.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    setSource(sourceFor());
    if (open) {
      setError(null);
      setTeamError(null);
      setAssetQuery("");
      setForm(buildForm());
    }
  }

  function set<K extends keyof typeof blank>(k: K, v: string) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  // ---- Cascade: customer -> site -> asset --------------------------------
  function selectCompany(id: string) {
    setForm((f) => {
      const keep = sites.find((s) => s.id === f.site_id)?.company_id === id;
      const contactOk = contacts.find((c) => c.id === f.contact_id)?.company_id === id;
      if (keep)
        return { ...f, company_id: id, contact_id: contactOk ? f.contact_id : "" };
      // Site no longer matches the customer — clear the site + its auto-filled
      // address/map (+ contact + assets) so stale wrong-customer data isn't saved.
      return {
        ...f,
        company_id: id,
        site_id: "",
        asset_ids: [],
        contact_id: contactOk ? f.contact_id : "",
        site_address: "",
        site_map_url: "",
      };
    });
  }
  function selectSite(id: string) {
    const s = sites.find((x) => x.id === id);
    setForm((f) => {
      const resolvedCompany = s?.company_id ?? f.company_id;
      const contactOk =
        !f.contact_id ||
        contacts.find((c) => c.id === f.contact_id)?.company_id === resolvedCompany;
      return {
        ...f,
        site_id: id,
        company_id: resolvedCompany,
        // Auto-fill from the site, but keep any typed value if the site has none.
        site_address: s?.address ?? f.site_address,
        site_map_url: s?.map_url ?? f.site_map_url,
        asset_ids: [],
        contact_id: contactOk ? f.contact_id : "",
      };
    });
  }

  /**
   * A case already answers what the top of this form asks — the customer, the
   * site, the contact, the machines with the fault — so picking one fills them
   * in rather than making somebody look them all up again.
   *
   * The typed fields are only filled when empty: a title already written is
   * the reason this was opened, and is not worth overwriting with the case's.
   */
  /**
   * A contract says whose it is and which site it covers, so picking one fills
   * those in the same way a case does. It does not say what the job is: the
   * contract's own title ("Solar PM 5Y — …") is a poor name for a
   * single visit, so the title is left to be written.
   */
  function selectContract(id: string) {
    const c = contracts.find((x) => x.id === id);
    if (!c) return set("contract_id", id);
    setForm((f) => withContract(f, c, sites));
  }

  /** Which of the two the job answers. Switching drops the other, because it is
   *  one or the other — a job is not raised under a contract and a case both. */
  function switchSource(next: "case" | "contract") {
    // Switching throws away the case or contract already picked, so then it
    // is an edit like any other. A chip fires no DOM event of its own, and the
    // dialog counts edits by the change events that reach it — one is sent by
    // hand. With nothing picked there is nothing to lose, and a form nobody
    // has filled in should still close without being asked about.
    const dropped = next === "case" ? form.contract_id : form.case_id;
    if (next !== source && dropped) {
      formRef.current?.dispatchEvent(new Event("change", { bubbles: true }));
    }
    setSource(next);
    setForm((f) => ({ ...f, [next === "case" ? "contract_id" : "case_id"]: "" }));
  }

  function selectCase(id: string) {
    const c = cases.find((x) => x.id === id);
    if (!c) return set("case_id", id); // cleared, or a case the list no longer has
    setForm((f) => withCase(f, c, sites, contacts));
  }

  // Memoized as Combobox option arrays: these walk org-sized lists (sites
  // alone is thousands of rows), and without stable identities every
  // keystroke in the title box re-filtered all five and invalidated the
  // Combobox's own memos on top.
  const siteOptions = useMemo(() => {
    const list = form.company_id
      ? sites.filter((s) => s.company_id === form.company_id || s.id === form.site_id)
      : sites;
    return list.map((s) => ({ value: s.id, label: s.name }));
  }, [sites, form.company_id, form.site_id]);
  const contactOptions = useMemo(() => {
    const list = form.company_id
      ? contacts.filter((c) => c.company_id === form.company_id || c.id === form.contact_id)
      : contacts;
    return list.map((c) => ({ value: c.id, label: c.name }));
  }, [contacts, form.company_id, form.contact_id]);
  const caseOptions = useMemo(() => {
    const list = form.company_id
      ? cases.filter((c) => c.company_id === form.company_id || c.id === form.case_id)
      : cases;
    return list.map((c) => ({ value: c.id, label: c.name }));
  }, [cases, form.company_id, form.case_id]);
  const contractOptions = useMemo(() => {
    const list = form.company_id
      ? contracts.filter((c) => c.company_id === form.company_id || c.id === form.contract_id)
      : contracts;
    return list.map((c) => ({ value: c.id, label: c.name }));
  }, [contracts, form.company_id, form.contract_id]);
  const technicianOptions = useMemo(
    () => [
      ...teams.map((t) => {
        const lead = leaderOf(t);
        return {
          value: TEAM + t.id,
          label: t.name,
          hint: lead
            ? `ทีม ${t.members.length} คน · หัวหน้า ${lead.name}`
            : "ทีม · ยังไม่มีหัวหน้า",
        };
      }),
      ...technicians.map((t) => ({ value: t.id, label: t.name })),
    ],
    [technicians, teams]
  );
  const team = form.team_id ? teams.find((t) => t.id === form.team_id) ?? null : null;
  /** A team stands for its leader and the rest of it; a technician, for themselves. */
  function selectTechnician(v: string) {
    setTeamError(null);
    if (!v.startsWith(TEAM)) {
      setForm((f) => ({ ...f, technician_id: v, team_id: "" }));
      return;
    }
    const picked = teams.find((t) => t.id === v.slice(TEAM.length));
    const lead = picked && leaderOf(picked);
    if (!picked || !lead) {
      setTeamError(
        `${picked?.name ?? "ทีมนี้"} ยังไม่มีหัวหน้าทีม — ตั้งหัวหน้าที่หน้ากองช่างก่อน จึงจะจ่ายงานให้ทีมได้`
      );
      return;
    }
    // Back to the team the job already has: whoever leads the job still does.
    const same = editing?.technician_id && editing.team_id === picked.id;
    setForm((f) => ({
      ...f,
      technician_id: same ? editing.technician_id! : lead.id,
      team_id: picked.id,
    }));
  }
  // ---- Assets: loaded per site, as the site is picked -----------------------
  // The org has thousands of assets and the form only ever lists one site's
  // worth, plus whatever is already ticked. `assetPool` only grows, so going
  // back to a site already loaded costs nothing.
  const [assetPool, setAssetPool] = useState<AssetOption[]>([]);
  const [loadedSites, setLoadedSites] = useState<Set<string>>(() => new Set());
  const [triedKeys, setTriedKeys] = useState<Set<string>>(() => new Set());
  const [assetError, setAssetError] = useState<string | null>(null);
  const poolIds = useMemo(() => new Set(assetPool.map((a) => a.id)), [assetPool]);
  // What is still missing: this site (if not loaded yet) and any ticked asset
  // the pool doesn't have. "|" means nothing.
  const assetLoadKey = `${form.site_id && !loadedSites.has(form.site_id) ? form.site_id : ""}|${form.asset_ids
    .filter((id) => !poolIds.has(id))
    .sort()
    .join(",")}`;
  const assetsLoading = assetLoadKey !== "|" && !triedKeys.has(assetLoadKey) && !assetError;
  useEffect(() => {
    if (assetLoadKey === "|" || triedKeys.has(assetLoadKey)) return;
    const [site, idList] = assetLoadKey.split("|");
    let live = true;
    loadWorkOrderAssets(site || null, idList ? idList.split(",") : [])
      .then((res) => {
        if (!live) return;
        setTriedKeys((prev) => new Set(prev).add(assetLoadKey));
        if (!res.ok) return setAssetError(res.error);
        setAssetError(null);
        setAssetPool((prev) => {
          const have = new Set(prev.map((a) => a.id));
          return [...prev, ...res.data.filter((a) => !have.has(a.id))];
        });
        if (site) setLoadedSites((prev) => new Set(prev).add(site));
      })
      .catch((e: unknown) => {
        if (live) setAssetError(e instanceof Error ? e.message : "โหลดรายการ Asset ไม่สำเร็จ");
      });
    return () => {
      live = false;
    };
  }, [assetLoadKey, triedKeys]);

  const visibleAssets = useMemo(
    () =>
      assetPool.filter(
        (a) =>
          (form.site_id && a.site_id === form.site_id) || form.asset_ids.includes(a.id)
      ),
    [assetPool, form.site_id, form.asset_ids]
  );
  const shownAssets = useMemo(() => {
    const q = assetQuery.trim().toLowerCase();
    return q
      ? visibleAssets.filter((a) => a.name.toLowerCase().includes(q))
      : visibleAssets;
  }, [visibleAssets, assetQuery]);
  const allShownSelected =
    shownAssets.length > 0 && shownAssets.every((a) => form.asset_ids.includes(a.id));

  function toggleAsset(id: string) {
    setForm((f) => ({
      ...f,
      asset_ids: f.asset_ids.includes(id)
        ? f.asset_ids.filter((x) => x !== id)
        : [...f.asset_ids, id],
    }));
  }
  function toggleAllShown() {
    const ids = shownAssets.map((a) => a.id);
    setForm((f) => ({
      ...f,
      asset_ids: allShownSelected
        ? f.asset_ids.filter((x) => !ids.includes(x))
        : [...new Set([...f.asset_ids, ...ids])],
    }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveWorkOrder({
        id: editing?.id,
        title: form.title,
        type: form.type as WorkOrder["type"],
        status: form.status as WorkOrder["status"],
        priority: form.priority as WorkOrder["priority"],
        job_classes: form.job_classes,
        billing: form.billing || null,
        board_key: form.board_key || null,
        case_id: form.case_id || null,
        asset_ids: form.asset_ids,
        technician_id: form.technician_id || null,
        team_id: form.team_id || null,
        company_id: form.company_id || null,
        site_id: form.site_id || null,
        contact_id: form.contact_id || null,
        contract_id: form.contract_id || null,
        visit_id: form.visit_id || null,
        scheduled_start: form.scheduled_start || null,
        scheduled_end: form.scheduled_end || null,
        site_address: form.site_address,
        site_map_url: form.site_map_url,
        description: form.description,
      });
      if (!res.ok) return setError(res.error);
      onSaved();
    });
  }

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? "แก้ไขใบสั่งงาน" : "สร้างใบสั่งงาน"}
      size="xl"
    >
      <form ref={formRef} onSubmit={submit} className="space-y-4">
        {/* First, because it is the question that answers most of the others:
            a case or a contract fills in the customer, the site and the rest. */}
        <div>
          <Label htmlFor={source === "case" ? "case_id" : "contract_id"}>งานนี้มาจาก</Label>
          <div role="group" aria-label="งานนี้มาจาก" className="mb-2 flex flex-wrap gap-2">
            {([
              { key: "case", label: "เคส (แจ้งซ่อม, งานโครงการ)" },
              { key: "contract", label: "สัญญาบริการ" },
            ] as const).map((s) => (
              // A form control, so the full height of one under a thumb.
              <Chip
                key={s.key}
                active={source === s.key}
                onClick={() => switchSource(s.key)}
                className="text-sm pointer-coarse:h-11"
              >
                {s.label}
              </Chip>
            ))}
          </div>
          {source === "case" ? (
            <Combobox
              id="case_id"
              value={form.case_id}
              onChange={selectCase}
              placeholder="— เลือกเคส (ไม่ระบุก็ได้) —"
              options={caseOptions}
            />
          ) : (
            <Combobox
              id="contract_id"
              value={form.contract_id}
              onChange={selectContract}
              placeholder="— เลือกสัญญาบริการ (ไม่ระบุก็ได้) —"
              options={contractOptions}
            />
          )}
        </div>

        <div>
          <Label htmlFor="title">ชื่องาน *</Label>
          <Input
            id="title"
            value={form.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="เช่น ติดตั้งโซลาร์ 10kW อาคาร A"
            required
            autoFocus
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="min-w-0">
            <Label htmlFor="type">ประเภทงาน</Label>
            {/* Typed into rather than scrolled: the list of machines keeps
                growing. A job filed under a value this list no longer has keeps
                it as an option of its own, so the field still shows what the
                job holds and saving does not quietly swap it for another. */}
            <Combobox
              id="type"
              value={form.type}
              onChange={(v) => set("type", v)}
              allowClear={false}
              placeholder="— เลือกประเภทงาน —"
              options={woTypeOptions(form.type)}
            />
          </div>
          <div className="min-w-0">
            <Label htmlFor="status">สถานะ</Label>
            <Select id="status" value={form.status} onChange={(e) => set("status", e.target.value)}>
              {WO_STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-0">
            <Label htmlFor="priority">ความสำคัญ</Label>
            <Select
              id="priority"
              value={form.priority}
              onChange={(e) => set("priority", e.target.value)}
            >
              {WO_PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </Select>
            {slaHint ? (
              <p className="mt-1 break-words text-xs text-muted-foreground">
                {slaHint.reason} · แนะนำ “
                {WO_PRIORITIES.find((p) => p.value === slaHint.priority)?.label}”
              </p>
            ) : null}
          </div>
        </div>

        {/* Cascade: เลือกลูกค้า -> ไซต์ -> (Asset ด้านล่าง) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="min-w-0">
            <Label htmlFor="company_id">ลูกค้า (บริษัท)</Label>
            <Combobox
              id="company_id"
              value={form.company_id}
              onChange={selectCompany}
              placeholder="— ไม่ระบุ —"
              options={companies.map((c) => ({ value: c.id, label: c.name }))}
            />
          </div>
          <div className="min-w-0">
            <Label htmlFor="site_id">ไซต์งาน</Label>
            <Combobox
              id="site_id"
              value={form.site_id}
              onChange={selectSite}
              placeholder={form.company_id ? "— เลือกไซต์ —" : "— เลือกลูกค้าก่อน —"}
              options={siteOptions}
            />
          </div>
          <div className="min-w-0">
            <Label htmlFor="contact_id">ผู้ติดต่อ</Label>
            <Combobox
              id="contact_id"
              value={form.contact_id}
              onChange={(v) => set("contact_id", v)}
              placeholder="— ไม่ระบุ —"
              options={contactOptions}
            />
          </div>
        </div>

        <div>
          <div id="job_classes_label" className="mb-1.5 text-sm font-medium">
            ประเภทงาน (CM/PM/ติดตั้ง/อื่นๆ · เลือกได้หลายข้อ)
          </div>
          <div
            role="group"
            aria-labelledby="job_classes_label"
            className="grid grid-cols-1 gap-x-3 gap-y-2 min-[420px]:grid-cols-2 sm:grid-cols-3"
          >
            {WO_JOB_CLASS.map((j) => (
              <label
                key={j.value}
                className="flex min-w-0 cursor-pointer items-center gap-2 text-sm pointer-coarse:min-h-11"
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 accent-[color:var(--primary)]"
                  checked={form.job_classes.includes(j.value)}
                  onChange={() =>
                    setForm((f) => ({
                      ...f,
                      job_classes: f.job_classes.includes(j.value)
                        ? f.job_classes.filter((x) => x !== j.value)
                        : [...f.job_classes, j.value],
                    }))
                  }
                />
                {j.label}
              </label>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <Label htmlFor="billing">การเรียกเก็บ</Label>
            <Select id="billing" value={form.billing} onChange={(e) => set("billing", e.target.value)}>
              <option value="">— ไม่ระบุ —</option>
              {WO_BILLING.map((b) => (
                <option key={b.value} value={b.value}>
                  {b.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="min-w-0">
            <Label htmlFor="board_key">Service Board</Label>
            <Select id="board_key" value={form.board_key} onChange={(e) => set("board_key", e.target.value)}>
              <option value="">— ไม่ระบุ —</option>
              {SERVICE_BOARDS.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </Select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <Label htmlFor="technician_id">ช่างผู้รับผิดชอบ</Label>
            <Combobox
              id="technician_id"
              value={team ? TEAM + team.id : form.technician_id}
              onChange={selectTechnician}
              placeholder="— ยังไม่มอบหมาย —"
              options={technicianOptions}
            />
            {teamError ? (
              <p role="alert" className="mt-1.5 break-words text-xs text-destructive">
                {teamError}
              </p>
            ) : team ? (
              <p className="mt-1.5 break-words text-xs text-muted-foreground">
                หัวหน้างาน{" "}
                {team.members.find((m) => m.id === form.technician_id)?.name ??
                  technicians.find((t) => t.id === form.technician_id)?.name ??
                  "—"}
                {" · "}ลูกทีม{" "}
                {team.members
                  .filter((m) => m.id !== form.technician_id)
                  .map((m) => m.name)
                  .join(", ") || "ไม่มี"}
              </p>
            ) : null}
          </div>
        </div>

        <div>
          <Label>
            Asset / ประกัน (เลือกได้หลายรายการ · {form.asset_ids.length} ที่เลือก)
          </Label>
          {!form.site_id ? (
            <p className="rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
              เลือกไซต์ก่อน จึงจะเลือก Asset ได้
            </p>
          ) : (
            <div className="rounded-md border border-border">
              <div className="border-b border-border p-2">
                <Input
                  value={assetQuery}
                  onChange={(e) => setAssetQuery(e.target.value)}
                  placeholder="พิมพ์ค้นหา Asset (รหัส / ชื่อ / Serial)…"
                  aria-label="ค้นหา Asset"
                  enterKeyHint="search"
                  // Enter here is "search", and the list filters as it is
                  // typed; left alone it would submit the whole form.
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.preventDefault();
                  }}
                  // Compact for a mouse; under a thumb the usual field height,
                  // which is also what fits the 16px text a touch field gets.
                  className="h-8 pointer-coarse:h-(--control-h)"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 border-b border-border bg-muted/40 px-3 py-2 text-sm font-medium pointer-coarse:min-h-11">
                <input
                  type="checkbox"
                  className="h-4 w-4 shrink-0 accent-[color:var(--primary)]"
                  checked={allShownSelected}
                  onChange={toggleAllShown}
                  disabled={shownAssets.length === 0}
                />
                เลือกทั้งหมด ({shownAssets.length})
              </label>
              <div className="max-h-48 overflow-y-auto">
                {assetError ? (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-3 text-sm text-destructive">
                    <p role="alert" className="min-w-0 break-words">
                      โหลดรายการ Asset ไม่สำเร็จ: {assetError}
                    </p>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="text-foreground"
                      onClick={() => {
                        setAssetError(null);
                        setTriedKeys(new Set());
                      }}
                    >
                      ลองใหม่
                    </Button>
                  </div>
                ) : shownAssets.length === 0 ? (
                  <p className="px-3 py-3 text-sm text-muted-foreground">
                    {assetsLoading ? "กำลังโหลดรายการ Asset…" : "ไม่พบ Asset ในไซต์นี้"}
                  </p>
                ) : (
                  shownAssets.map((a) => (
                    <label
                      key={a.id}
                      className="flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm hover:bg-muted/40 active:bg-muted/70 pointer-coarse:min-h-11"
                    >
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0 accent-[color:var(--primary)]"
                        checked={form.asset_ids.includes(a.id)}
                        onChange={() => toggleAsset(a.id)}
                      />
                      {/* Wraps rather than cuts: two machines of one model
                          differ only at the end of the name, by serial. */}
                      <span className="min-w-0 break-words">{a.name}</span>
                    </label>
                  ))
                )}
              </div>
            </div>
          )}
          <p className="mt-1 text-xs text-muted-foreground">
            งานในประกันให้เลือก Asset ที่อยู่ในประกัน · ที่อยู่หน้างานเติมอัตโนมัติจากไซต์
          </p>
        </div>

        {/* Two fields rather than one range: the time to be on site is what a
            technician is held to, and the return is often set later or not at
            all. Moving the start past the return clears the return. */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="min-w-0">
            <Label htmlFor="scheduled_start">เวลาไป</Label>
            <DatePicker
              id="scheduled_start"
              value={form.scheduled_start}
              placeholder="เลือกวันเวลาไป"
              onChange={(v) =>
                setForm((f) => ({
                  ...f,
                  scheduled_start: v,
                  scheduled_end: v && f.scheduled_end && f.scheduled_end < v ? "" : f.scheduled_end,
                }))
              }
            />
          </div>
          <div className="min-w-0">
            <Label htmlFor="scheduled_end">เวลากลับ</Label>
            <DatePicker
              id="scheduled_end"
              value={form.scheduled_end}
              placeholder="เลือกวันเวลากลับ"
              defaultTime="17:00"
              onChange={(v) => set("scheduled_end", v)}
            />
          </div>
        </div>

        <div>
          <Label htmlFor="site_address">ที่อยู่หน้างาน</Label>
          <Input
            id="site_address"
            value={form.site_address}
            onChange={(e) => set("site_address", e.target.value)}
          />
        </div>
        <div>
          <Label htmlFor="site_map_url">ลิงก์แผนที่ (Google Maps)</Label>
          <Input
            id="site_map_url"
            value={form.site_map_url}
            onChange={(e) => set("site_map_url", e.target.value)}
            placeholder="https://maps.google.com/…"
            // The link keyboard without type="url": that type has the browser
            // refuse the form over a link saved without its https://, and the
            // rest of the job could not be edited until it was fixed.
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
        </div>
        <div>
          <Label htmlFor="description">รายละเอียดงาน</Label>
          <Textarea
            id="description"
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
          />
        </div>

        {/* The error sits with the buttons, which stay on screen: at the top of
            a form this long it would be out of sight of the Save that caused
            it. */}
        <ModalFooter>
          {error ? (
            <p role="alert" className="break-words text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="button" variant="secondary" onClick={onClose}>
            ยกเลิก
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "สร้างใบสั่งงาน"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
