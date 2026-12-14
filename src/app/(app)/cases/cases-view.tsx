"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Box,
  FileText,
  LifeBuoy,
  Loader2,
  Paperclip,
  Pencil,
  Plus,
  Search,
  Trash2,
  Wrench,
  X,
} from "lucide-react";
import type { Case, CaseStatus, SlaPriority } from "@/lib/database.types";
import { SLA_PRIORITIES, proposedDue, slaMeta, slaState } from "@/lib/sla";
import { useNow } from "@/lib/use-now";
import { createClient } from "@/lib/supabase/client";
import { shrinkImage } from "@/lib/image";
import { PageHeader } from "@/components/app/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { Textarea } from "@/components/ui/textarea";
import { Modal } from "@/components/ui/modal";
import { DatePicker } from "@/components/ui/date-picker";
import { EmptyState } from "@/components/ui/empty-state";
import {
  useDataTable,
  DataTablePager,
  DataTableHead,
  DataTableNoMatch,
  DataTableFilterToggle,
  type ColumnDef,
} from "@/components/ui/data-table";
import { cn } from "@/lib/utils";
import { bangkokInputToIso, fmtDate, fmtDateTime, isoToBangkokInput } from "@/lib/format";
import {
  CASE_DEPTS,
  CASE_STATUS,
  DEFAULT_CASE_DEPT,
  caseStatusMeta,
  type CaseDept,
} from "./constants";
import { useStoredChoice } from "@/lib/use-stored-choice";
import { typeLabel, woTypeOptions } from "../work-orders/constants";
import {
  saveCase,
  deleteCase,
  addCaseAttachment,
  deleteCaseAttachment,
  quickAddContact,
  loadCaseSiteAssets,
} from "./actions";
import { sitesOf } from "@/lib/linked-pickers";

type Option = { id: string; name: string };
type SiteOption = { id: string; name: string; company_id: string | null };
type AssetOption = { id: string; name: string; site_id: string | null; status: string };
type AssetCond = "operational" | "degraded" | "down";
type CaseAssetLink = {
  case_id: string;
  equipment_id: string;
  condition: AssetCond | null;
};
/** Affected-asset picker state: asset id -> reported condition ("" = unset). */
type AssetSel = Record<string, "" | AssetCond>;

const CONDITIONS: { value: AssetCond; label: string; cls: string }[] = [
  { value: "operational", label: "ใช้งานได้", cls: "border-green-500 bg-green-50 text-green-700" },
  { value: "degraded", label: "พอใช้งานได้", cls: "border-amber-500 bg-amber-50 text-amber-700" },
  { value: "down", label: "ใช้งานไม่ได้", cls: "border-red-500 bg-red-50 text-red-700" },
];
type Attachment = {
  id: string;
  case_id: string;
  path: string;
  name: string;
  mime: string;
  url: string;
};
const STATUS = CASE_STATUS;
const statusMeta = caseStatusMeta;
const BOARD_CHOICES: readonly (CaseDept | "all")[] = ["all", ...CASE_DEPTS];

export function CasesView({
  cases,
  respondedAt,
  companies,
  contacts,
  sites,
  assetNames,
  caseAssets,
  supporters,
  dispatchers,
  attachments,
  canManage,
  orgId,
  initialQuery = "",
  limitHit = false,
}: {
  cases: Case[];
  /** Case id → when a technician first started work on it (SLA clock stop). */
  respondedAt: Record<string, string>;
  companies: Option[];
  contacts: (Option & { company_id?: string | null })[];
  sites: SiteOption[];
  /** Names of the assets linked to the listed cases — not the whole register;
   *  the form loads a site's assets when the site is picked. */
  assetNames: Record<string, string>;
  caseAssets: CaseAssetLink[];
  supporters: Option[];
  /** Members holding the Dispatcher role — who a case can be assigned to. */
  dispatchers: Option[];
  attachments: Attachment[];
  canManage: boolean;
  orgId: string;
  initialQuery?: string;
  limitHit?: boolean;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);

  // Mirror the search box into ?q= (debounced) so the server can search the
  // whole table — the list itself is capped to the newest rows.
  const [lastPushedQ, setLastPushedQ] = useState(initialQuery);
  useEffect(() => {
    const t = setTimeout(() => {
      const q = query.trim();
      if (q === lastPushedQ) return;
      setLastPushedQ(q);
      router.replace(q ? `/cases?q=${encodeURIComponent(q)}` : "/cases", {
        scroll: false,
      });
    }, 300);
    return () => clearTimeout(t);
  }, [query, router, lastPushedQ]);

  // Back/forward restoring a different ?q= re-renders with a new initialQuery
  // this box never typed — adopt it, without clobbering newer keystrokes.
  const [prevInitialQuery, setPrevInitialQuery] = useState(initialQuery);
  if (prevInitialQuery !== initialQuery) {
    setPrevInitialQuery(initialQuery);
    if (initialQuery !== lastPushedQ) {
      setLastPushedQ(initialQuery);
      setQuery(initialQuery);
    }
  }
  const [statusFilter, setStatusFilter] = useState<CaseStatus | "all">("all");
  // Each person mostly works one board — open on the one they picked last time.
  const [boardFilter, setBoardFilter] = useStoredChoice<CaseDept | "all">(
    "cases.board",
    BOARD_CHOICES,
    "all"
  );
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Case | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const EMPTY = {
    subject: "",
    status: "open" as CaseStatus,
    case_type: "",
    case_from: "ลูกค้า",
    dept_code: DEFAULT_CASE_DEPT as string,
    customer_wo_ref: "",
    employee: "",
    team: "",
    company_id: "",
    contact_id: "",
    site_id: "",
    supporter_id: "",
    case_date: "",
    sla_priority: "" as SlaPriority | "",
    sla_due_at: "",
    note: "",
    action: "",
  };
  const [form, setForm] = useState(EMPTY);
  // True while the SLA due time is the one the priority proposed, so a later
  // change of priority or case date can move it; false once someone types one.
  const [dueAuto, setDueAuto] = useState(true);
  const now = useNow();
  // Affected assets (checkbox picker) + their reported condition.
  const [assetSel, setAssetSel] = useState<AssetSel>({});
  // Files chosen in the form; uploaded after the case is saved (so a brand-new
  // case has an id to attach to).
  const [newFiles, setNewFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);

  // A contact added from this form, kept locally so the picker offers it the
  // moment it exists rather than after the page has been round to the server.
  const [extraContacts, setExtraContacts] = useState<Option[]>([]);
  const [addingContact, setAddingContact] = useState(false);
  const [savingContact, setSavingContact] = useState(false);
  const [newContact, setNewContact] = useState({ name: "", phone: "" });
  /** A case just opened, waiting to be told whether it needs a work order. */
  const [justCreated, setJustCreated] = useState<{ id: string; subject: string } | null>(null);

  // Narrowed to the chosen customer's people (the picked one always stays
  // visible); contacts added from this very form ride along regardless.
  const contactOptions = useMemo(() => {
    const seen = new Set(contacts.map((c) => c.id));
    const extras = extraContacts.filter((c) => !seen.has(c.id));
    const base = form.company_id
      ? contacts.filter(
          (c) => c.company_id === form.company_id || c.id === form.contact_id
        )
      : contacts;
    return [...base, ...extras];
  }, [contacts, extraContacts, form.company_id, form.contact_id]);

  function addContact() {
    const name = newContact.name.trim();
    if (!name || savingContact) return;
    setSavingContact(true);
    startTransition(async () => {
      const res = await quickAddContact({
        name,
        phone: newContact.phone,
        company_id: form.company_id || null,
      });
      setSavingContact(false);
      if (!res.ok) return alert(res.error);
      const id = res.id;
      if (!id) return;
      setExtraContacts((xs) => [...xs, { id, name }]);
      setForm((f) => ({ ...f, contact_id: id }));
      setNewContact({ name: "", phone: "" });
      setAddingContact(false);
    });
  }

  const boardCases = useMemo(
    () => (boardFilter === "all" ? cases : cases.filter((c) => c.dept_code === boardFilter)),
    [cases, boardFilter]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return boardCases.filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        (c.code || "").toLowerCase().includes(q) ||
        c.subject.toLowerCase().includes(q) ||
        (c.employee || "").toLowerCase().includes(q) ||
        (c.customer_wo_ref || "").toLowerCase().includes(q) ||
        (c.note || "").toLowerCase().includes(q)
      );
    });
  }, [boardCases, query, statusFilter]);

  const siteName = useMemo(() => {
    const m = new Map(sites.map((s) => [s.id, s.name]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [sites]);

  const assetName = useMemo(
    () => (id: string) => assetNames[id] ?? "—",
    [assetNames]
  );

  // Affected-asset names per case, for the list.
  const assetsByCase = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const link of caseAssets) {
      const arr = m.get(link.case_id) ?? [];
      arr.push(assetName(link.equipment_id));
      m.set(link.case_id, arr);
    }
    return m;
  }, [caseAssets, assetName]);

  // Assets available to tick for the form's currently-selected site, fetched
  // when the site is picked and kept per site for the life of the page.
  const [assetsBySite, setAssetsBySite] = useState<Record<string, AssetOption[]>>({});
  const [siteAssetsError, setSiteAssetsError] = useState<string | null>(null);
  const siteAssetsLoaded = !form.site_id || form.site_id in assetsBySite;
  const siteAssetsLoading = open && !siteAssetsLoaded && !siteAssetsError;
  useEffect(() => {
    const siteId = form.site_id;
    if (!open || !siteId || siteId in assetsBySite || siteAssetsError) return;
    let live = true;
    loadCaseSiteAssets(siteId)
      .then((res) => {
        if (!live) return;
        if (!res.ok) return setSiteAssetsError(res.error);
        setAssetsBySite((prev) => ({ ...prev, [siteId]: res.data }));
      })
      .catch((e: unknown) => {
        if (live) setSiteAssetsError(e instanceof Error ? e.message : "โหลดรายการเครื่องไม่สำเร็จ");
      });
    return () => {
      live = false;
    };
  }, [open, form.site_id, assetsBySite, siteAssetsError]);
  const siteAssets = useMemo(
    () => (form.site_id ? assetsBySite[form.site_id] ?? [] : []),
    [assetsBySite, form.site_id]
  );

  const columns = useMemo<ColumnDef<Case>[]>(
    () => [
      {
        key: "code",
        header: "รหัสเคส",
        sortAccessor: (c) => c.code,
        // Typed into rather than picked from: "UNG" narrows to one department,
        // "0826" to one month, and the whole code to one case.
        filter: { kind: "text", accessor: (c) => c.code },
      },
      {
        key: "subject",
        header: "เคส",
        sortAccessor: (c) => c.subject,
        filter: { kind: "text", accessor: (c) => c.subject },
      },
      {
        key: "case_type",
        header: "ประเภท",
        sortAccessor: (c) => (c.case_type ? typeLabel(c.case_type) : ""),
        filter: { kind: "text", accessor: (c) => (c.case_type ? typeLabel(c.case_type) : "") },
      },
      {
        key: "employee",
        header: "ผู้รับผิดชอบ",
        sortAccessor: (c) => c.employee,
        filter: { kind: "text", accessor: (c) => c.employee },
      },
      {
        key: "site",
        header: "ไซต์",
        sortAccessor: (c) => siteName(c.site_id) ?? null,
        filter: { kind: "select", accessor: (c) => siteName(c.site_id) ?? null },
      },
      {
        key: "case_date",
        header: "วันที่",
        sortAccessor: (c) => c.case_date,
      },
      {
        key: "sla",
        header: "SLA",
        // Nearest deadline first when sorted ascending.
        sortAccessor: (c) => c.sla_due_at,
        filter: { kind: "select", accessor: (c) => c.sla_priority },
      },
      {
        key: "status",
        header: "สถานะ",
        sortAccessor: (c) => c.status,
      }, // filtered via the status chips above
      { key: "_actions", header: "" },
    ],
    [siteName]
  );
  const table = useDataTable(filtered, columns, {
    initialSort: { key: "case_date", dir: "desc" },
  });

  function openCreate() {
    setEditing(null);
    // A case opened while looking at one board belongs to that board.
    setForm({ ...EMPTY, dept_code: boardFilter === "all" ? EMPTY.dept_code : boardFilter });
    setDueAuto(true);
    setAssetSel({});
    setNewFiles([]);
    // The add-contact panel must not reopen with last time's half-typed name.
    setAddingContact(false);
    setNewContact({ name: "", phone: "" });
    setError(null);
    setOpen(true);
  }
  function openEdit(c: Case) {
    setEditing(c);
    setForm({
      subject: c.subject,
      status: c.status,
      case_type: c.case_type || "",
      case_from: c.case_from || "",
      dept_code: c.dept_code || DEFAULT_CASE_DEPT,
      customer_wo_ref: c.customer_wo_ref || "",
      employee: c.employee || "",
      team: c.team || "",
      company_id: c.company_id || "",
      contact_id: c.contact_id || "",
      site_id: c.site_id || "",
      supporter_id: c.supporter_id || "",
      case_date: isoToBangkokInput(c.case_date),
      sla_priority: c.sla_priority ?? "",
      sla_due_at: isoToBangkokInput(c.sla_due_at),
      note: c.note || "",
      action: c.action || "",
    });
    // A saved due time is someone's decision; it moves only when they move it.
    setDueAuto(!c.sla_due_at);
    // Pre-tick the assets already on this case, with their saved conditions.
    const sel: AssetSel = {};
    for (const link of caseAssets) {
      if (link.case_id === c.id) sel[link.equipment_id] = link.condition ?? "";
    }
    setAssetSel(sel);
    setNewFiles([]);
    setError(null);
    setOpen(true);
  }

  // Selecting a customer / site narrows what can be ticked — prune stale picks.
  function changeCompany(company_id: string) {
    // Re-picking the same customer must not wipe the site and the ticks.
    if (company_id === form.company_id) return;
    setForm((f) => {
      // The old customer's contact must not survive onto the new one's case.
      const contactOk =
        contacts.find((c) => c.id === f.contact_id)?.company_id === company_id;
      return {
        ...f,
        company_id,
        site_id: "",
        contact_id: contactOk ? f.contact_id : "",
      };
    });
    setAssetSel({});
  }
  function changeSite(site_id: string) {
    // Picking the site that is already picked changes nothing — the ticks stay.
    if (site_id === form.site_id) return;
    // A site brings its customer with it, so the box need not wait for one.
    setForm((f) => ({
      ...f,
      site_id,
      company_id: sites.find((s) => s.id === site_id)?.company_id ?? f.company_id,
    }));
    // An asset belongs to one site, so ticks made under another site go.
    setAssetSel({});
    setSiteAssetsError(null);
  }
  /** The due time a priority proposes for this form, as a picker value. */
  function proposedInput(p: SlaPriority | "", caseDate: string) {
    if (!p) return "";
    // A case with no date counts from when it was logged.
    const from = bangkokInputToIso(caseDate) ?? editing?.created_at ?? new Date();
    return isoToBangkokInput(proposedDue(p, from));
  }
  function changeSlaPriority(p: SlaPriority | "") {
    setForm((f) => ({
      ...f,
      sla_priority: p,
      // A new priority is a new promise: its due time replaces the old one.
      sla_due_at: proposedInput(p, f.case_date),
    }));
    setDueAuto(true);
  }
  function changeCaseDate(v: string) {
    setForm((f) => ({
      ...f,
      case_date: v,
      sla_due_at: f.sla_priority && dueAuto ? proposedInput(f.sla_priority, v) : f.sla_due_at,
    }));
  }
  function toggleAsset(id: string) {
    setAssetSel((sel) => {
      const next = { ...sel };
      if (id in next) delete next[id];
      else next[id] = "";
      return next;
    });
  }
  function setAssetCond(id: string, cond: AssetCond) {
    setAssetSel((sel) => ({ ...sel, [id]: sel[id] === cond ? "" : cond }));
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const res = await saveCase({
        id: editing?.id,
        ...form,
        company_id: form.company_id || null,
        contact_id: form.contact_id || null,
        site_id: form.site_id || null,
        supporter_id: form.supporter_id || null,
        assets: Object.entries(assetSel).map(([equipment_id, condition]) => ({
          equipment_id,
          condition: condition || null,
        })),
        case_date: form.case_date || null,
      });
      if (!res.ok) return setError(res.error);

      // Upload queued attachments now that the case has an id.
      const caseId = res.id ?? editing?.id;
      if (caseId && newFiles.length > 0) {
        setUploading(true);
        // try/finally: a thrown network error must not leave the dialog stuck
        // on "uploading" with the save half-done.
        try {
          const supabase = createClient();
          const errors = (
            await Promise.all(
              newFiles.map(async (original) => {
                try {
                  // Photos of a fault are the bulk of what gets attached;
                  // anything that is not an image comes back untouched.
                  const file = await shrinkImage(original);
                  const ext = file.name.split(".").pop() || "bin";
                  const rand = Math.random().toString(36).slice(2, 8);
                  const path = `${orgId}/${caseId}/${Date.now()}-${rand}.${ext}`;
                  const { error: upErr } = await supabase.storage
                    .from("case-files")
                    .upload(path, file, { cacheControl: "3600", upsert: false });
                  if (upErr) return `${file.name}: ${upErr.message}`;
                  const r = await addCaseAttachment(caseId, path, file.name, file.type);
                  return r.ok ? null : `${file.name}: ${r.error}`;
                } catch (e) {
                  return `${original.name}: ${e instanceof Error ? e.message : "อัปโหลดล้มเหลว"}`;
                }
              })
            )
          ).filter(Boolean);
          if (errors.length > 0)
            alert("แนบไฟล์ไม่สำเร็จบางไฟล์:\n" + errors.join("\n"));
        } finally {
          setUploading(false);
        }
      }

      setNewFiles([]);
      setOpen(false);
      // A new case is usually the start of a visit, not the end of the thought:
      // ask while the answer is still obvious rather than making somebody walk
      // to /work-orders and find the case again.
      if (!editing && caseId) setJustCreated({ id: caseId, subject: form.subject });
      router.refresh();
    });
  }

  function removeAttachment(a: Attachment) {
    if (!confirm(`ลบไฟล์แนบ "${a.name}"?`)) return;
    startTransition(async () => {
      const res = await deleteCaseAttachment(a.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }
  function remove(c: Case) {
    if (!confirm(`ลบเคส "${c.subject}"?`)) return;
    startTransition(async () => {
      const res = await deleteCase(c.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  const counts = useMemo(() => {
    const m: Record<string, number> = { all: boardCases.length };
    STATUS.forEach((s) => (m[s.value] = boardCases.filter((c) => c.status === s.value).length));
    return m;
  }, [boardCases]);
  const boardCounts = useMemo(() => {
    const m: Record<string, number> = { all: cases.length };
    CASE_DEPTS.forEach((d) => (m[d] = cases.filter((c) => c.dept_code === d).length));
    return m;
  }, [cases]);

  return (
    <div>
      <PageHeader title="เคส" subtitle="งานบริการ/คำร้องจากลูกค้า (Case Management)">
        {canManage ? (
          <Button onClick={openCreate}>
            <Plus className="h-4 w-4" /> เพิ่มเคส
          </Button>
        ) : null}
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative max-w-xs flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ค้นหาเคส…"
            className="pl-9"
          />
        </div>
        <DataTableFilterToggle table={table} />
        <div className="flex flex-wrap items-center gap-1" title="Service Board (จำค่าที่เลือกล่าสุด)">
          <span className="mr-1 text-xs text-muted-foreground">Service Board</span>
          {BOARD_CHOICES.map((b) => (
            <Chip key={b} active={boardFilter === b} onClick={() => setBoardFilter(b)}>
              {b === "all" ? "ทุกบอร์ด" : b} ({boardCounts[b]})
            </Chip>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          <Chip active={statusFilter === "all"} onClick={() => setStatusFilter("all")}>
            ทั้งหมด ({counts.all})
          </Chip>
          {STATUS.map((s) => (
            <Chip
              key={s.value}
              active={statusFilter === s.value}
              onClick={() => setStatusFilter(s.value)}
            >
              {s.label} ({counts[s.value]})
            </Chip>
          ))}
        </div>
      </div>

      {limitHit ? (
        <p className="mb-3 text-xs text-muted-foreground">
          แสดงเฉพาะรายการล่าสุด — พิมพ์ค้นหาเพื่อหารายการที่เก่ากว่า
        </p>
      ) : null}

      {cases.length === 0 ? (
        <EmptyState
          icon={LifeBuoy}
          title="ยังไม่มีเคส"
          description="บันทึกคำร้อง/ปัญหาจากลูกค้าเพื่อติดตามการแก้ไข"
          action={
            canManage ? (
              <Button onClick={openCreate}>
                <Plus className="h-4 w-4" /> เพิ่มเคส
              </Button>
            ) : null
          }
        />
      ) : (
        <div className="overflow-hidden rounded-lg border border-border bg-card shadow-sm">
          <table className="w-full text-sm">
            <DataTableHead
              table={table}
              sourceRows={cases}
              headClassName="uppercase tracking-wide"
            />
            <tbody>
              {table.rows.map((c) => {
                const meta = statusMeta(c.status);
                return (
                  <tr
                    key={c.id}
                    className="group border-b border-border last:border-0 hover:bg-muted/30"
                  >
                    <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-xs text-muted-foreground">
                      <Link href={`/cases/${c.id}`} className="hover:text-primary">
                        {c.code ?? "—"}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      {/* Opening the case goes to its page; the pencil still
                          opens the structural edit dialog. */}
                      <Link href={`/cases/${c.id}`} className="block text-left">
                        <div className="font-medium hover:text-primary">{c.subject}</div>
                        {c.customer_wo_ref ? (
                          <div className="font-mono text-xs text-muted-foreground">
                            WO ref. {c.customer_wo_ref}
                          </div>
                        ) : null}
                        {c.note ? (
                          <div className="max-w-md truncate text-xs text-muted-foreground">
                            {c.note}
                          </div>
                        ) : null}
                      </Link>
                      {(() => {
                        const names = assetsByCase.get(c.id) ?? [];
                        if (names.length === 0) return null;
                        const shown = names.slice(0, 3);
                        return (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {shown.map((n, i) => (
                              <span
                                key={i}
                                className="inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-xs text-accent-foreground"
                              >
                                <Box className="h-3 w-3" /> {n}
                              </span>
                            ))}
                            {names.length > shown.length ? (
                              <span className="text-xs text-muted-foreground">
                                +{names.length - shown.length}
                              </span>
                            ) : null}
                          </div>
                        );
                      })()}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{c.case_type ? typeLabel(c.case_type) : "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground">{c.employee || "—"}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {siteName(c.site_id) || "—"}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {c.case_date
                        ? fmtDate(c.case_date)
                        : "—"}
                    </td>
                    <td className="px-4 py-3">
                      <SlaCell c={c} respondedAt={respondedAt[c.id] ?? null} now={now} />
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={meta.tone}>{meta.label}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      {canManage ? (
                        <div className="flex justify-end gap-1 transition-opacity md:opacity-0 md:group-hover:opacity-100">
                          <Button variant="ghost" size="icon" onClick={() => openEdit(c)}>
                            <Pencil className="h-4 w-4" />
                          </Button>
                          <Button variant="ghost" size="icon" onClick={() => remove(c)}>
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
              <DataTableNoMatch table={table} />
            </tbody>
          </table>
          <DataTablePager table={table} />
        </div>
      )}

      {/* Straight after a case is opened: the visit it needs, or nothing. */}
      <Modal
        open={justCreated !== null}
        onClose={() => setJustCreated(null)}
        title="เปิดเคสแล้ว"
      >
        <div className="space-y-4">
          <p className="text-sm">
            <span className="font-medium">{justCreated?.subject}</span>
            <br />
            สร้างใบงานสำหรับเคสนี้เลยไหม? ลูกค้า ไซต์ ผู้ติดต่อ และเครื่องที่มีปัญหาจะถูกกรอกให้จากเคส
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setJustCreated(null)}>
              ยังไม่สร้าง
            </Button>
            <Button
              onClick={() => router.push(`/work-orders?case=${justCreated?.id ?? ""}`)}
            >
              <Wrench className="h-4 w-4" /> สร้างใบงาน
            </Button>
          </div>
        </div>
      </Modal>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "แก้ไขเคส" : "เพิ่มเคส"}
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4">
          {error ? (
            <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
          ) : null}
          {editing ? (
            <div className="rounded-md bg-muted/50 px-3 py-2">
              <div className="text-xs text-muted-foreground">รหัสเคส</div>
              <div className="font-mono text-sm font-medium">{editing.code ?? "—"}</div>
            </div>
          ) : (
            <div>
              <Label htmlFor="dept_code">แผนกที่เปิดเคส</Label>
              <Select
                id="dept_code"
                value={form.dept_code}
                onChange={(e) => setForm({ ...form, dept_code: e.target.value })}
              >
                {CASE_DEPTS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
              {/* The rest of the code is the database's to hand out — showing a
                  guess here would be a number somebody could quote before it
                  was true. */}
              <p className="mt-1 text-xs text-muted-foreground">
                รหัสเคสจะออกให้อัตโนมัติเมื่อบันทึก — {form.dept_code}-เดือนปี-ลำดับ 5 หลัก
              </p>
            </div>
          )}
          <div>
            <Label htmlFor="subject">หัวข้อ *</Label>
            <Input
              id="subject"
              value={form.subject}
              onChange={(e) => setForm({ ...form, subject: e.target.value })}
              required
              autoFocus
            />
          </div>
          <div>
            <Label htmlFor="customer_wo_ref">WO ref. ของลูกค้า (ถ้ามี)</Label>
            <Input
              id="customer_wo_ref"
              value={form.customer_wo_ref}
              onChange={(e) => setForm({ ...form, customer_wo_ref: e.target.value })}
              placeholder="รหัสใบงานที่ลูกค้าออกให้ เช่น 9476691D-1004179"
            />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <Label htmlFor="status">สถานะ</Label>
              <Select
                id="status"
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as CaseStatus })}
              >
                {STATUS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="case_type">ประเภท</Label>
              {/* The same list as a job's type, so a job raised from the case
                  starts on the right system. */}
              <Combobox
                id="case_type"
                value={form.case_type}
                onChange={(v) => setForm({ ...form, case_type: v })}
                placeholder="— เลือกประเภท —"
                options={woTypeOptions(form.case_type)}
              />
            </div>
            <div>
              <Label>วันที่</Label>
              <DatePicker value={form.case_date} onChange={changeCaseDate} />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="sla_priority">SLA (ระดับความเร่งด่วน)</Label>
              <Select
                id="sla_priority"
                value={form.sla_priority}
                onChange={(e) => changeSlaPriority(e.target.value as SlaPriority | "")}
              >
                <option value="">— ไม่มี SLA —</option>
                {SLA_PRIORITIES.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.value} · {p.label} ({p.response})
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label>ต้องเข้าหน้างานภายใน</Label>
              {form.sla_priority ? (
                <DatePicker
                  value={form.sla_due_at}
                  onChange={(v) => {
                    setDueAuto(false);
                    setForm({ ...form, sla_due_at: v });
                  }}
                />
              ) : (
                <p className="py-2 text-sm text-muted-foreground">—</p>
              )}
            </div>
            {form.sla_priority ? (
              <p className="col-span-2 -mt-1 text-xs text-muted-foreground">
                ตามสัญญา {form.sla_priority}: {slaMeta(form.sla_priority)?.response} — เวลาจริงขึ้นกับ Tier
                ของไซต์และ Asset Priority ที่ Shell กำหนด แก้กำหนดเวลาได้ถ้า Shell ให้เวลามากกว่านี้
              </p>
            ) : null}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="employee">ผู้รับผิดชอบ</Label>
              <Combobox
                id="employee"
                value={form.employee}
                onChange={(v) => setForm({ ...form, employee: v })}
                placeholder="— ไม่ระบุ —"
                options={[
                  ...dispatchers.map((d) => ({ value: d.name, label: d.name })),
                  // The column held free text before this was a list, so a name
                  // already on the case stays choosable — otherwise editing that
                  // case for any other reason would quietly clear it.
                  ...(form.employee && !dispatchers.some((d) => d.name === form.employee)
                    ? [{ value: form.employee, label: form.employee, hint: "ค่าเดิมในเคสนี้" }]
                    : []),
                ]}
              />
              {dispatchers.length === 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  ยังไม่มีสมาชิก role Dispatcher — กำหนดได้ที่หน้าผู้ใช้
                </p>
              ) : null}
            </div>
            <div>
              <Label htmlFor="team">ทีม</Label>
              <Input
                id="team"
                value={form.team}
                onChange={(e) => setForm({ ...form, team: e.target.value })}
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="company_id">ลูกค้า</Label>
              <Combobox
                id="company_id"
                value={form.company_id}
                onChange={changeCompany}
                placeholder="— ไม่ระบุ —"
                options={companies.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="contact_id">ผู้ติดต่อ</Label>
                <button
                  type="button"
                  onClick={() => setAddingContact((v) => !v)}
                  className="text-xs font-medium text-primary active:opacity-70"
                >
                  {addingContact ? "ยกเลิก" : "+ เพิ่มผู้ติดต่อใหม่"}
                </button>
              </div>
              <Combobox
                id="contact_id"
                value={form.contact_id}
                onChange={(v) => setForm({ ...form, contact_id: v })}
                placeholder="— ไม่ระบุ —"
                options={contactOptions.map((c) => ({ value: c.id, label: c.name }))}
              />
              {addingContact ? (
                <div className="mt-2 space-y-2 rounded-md border border-dashed border-border p-2">
                  <Input
                    value={newContact.name}
                    onChange={(e) => setNewContact({ ...newContact, name: e.target.value })}
                    placeholder="ชื่อผู้ติดต่อ"
                    // Enter here means "add this contact", not "save the case".
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addContact();
                      }
                    }}
                  />
                  <Input
                    value={newContact.phone}
                    onChange={(e) => setNewContact({ ...newContact, phone: e.target.value })}
                    placeholder="เบอร์โทร"
                    inputMode="tel"
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addContact();
                      }
                    }}
                  />
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">
                      {form.company_id
                        ? "จะผูกกับลูกค้าที่เลือกไว้"
                        : "ยังไม่ได้เลือกลูกค้า — ผู้ติดต่อจะยังไม่ผูกกับบริษัทใด"}
                    </p>
                    <Button
                      type="button"
                      size="sm"
                      onClick={addContact}
                      disabled={!newContact.name.trim() || savingContact}
                    >
                      {savingContact ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      {savingContact ? "กำลังเพิ่ม…" : "เพิ่ม"}
                    </Button>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="site_id">ไซต์</Label>
              <Combobox
                id="site_id"
                value={form.site_id}
                onChange={changeSite}
                placeholder={form.company_id ? "— เลือกไซต์ของลูกค้านี้ —" : "— เลือกไซต์ —"}
                options={sitesOf(sites, form.company_id, form.site_id).map((s) => ({
                  value: s.id,
                  label: s.name,
                }))}
              />
            </div>
            <div>
              <Label htmlFor="supporter_id">Technical Supporter</Label>
              <Select
                id="supporter_id"
                value={form.supporter_id}
                onChange={(e) => setForm({ ...form, supporter_id: e.target.value })}
              >
                <option value="">— ไม่ระบุ —</option>
                {supporters.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              {supporters.length === 0 ? (
                <p className="mt-1 text-xs text-muted-foreground">
                  ยังไม่มีสมาชิก role Technical Supporter — กำหนดได้ที่หน้าผู้ใช้
                </p>
              ) : null}
            </div>
          </div>
          {/* Affected assets — tick the machines with a problem. More can be
              added later after an on-site inspection (just edit the case). */}
          <div>
            <div className="flex items-center justify-between">
              <Label>เครื่องที่มีปัญหา</Label>
              {Object.keys(assetSel).length > 0 ? (
                <span className="text-xs text-muted-foreground">
                  เลือกแล้ว {Object.keys(assetSel).length} เครื่อง
                </span>
              ) : null}
            </div>
            {!form.site_id ? (
              <p className="mt-1 rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
                เลือกลูกค้าและไซต์ก่อน จึงจะเลือกเครื่องที่มีปัญหาได้
              </p>
            ) : siteAssetsError ? (
              <p className="mt-1 rounded-md border border-dashed border-border px-3 py-3 text-sm text-destructive">
                โหลดรายการเครื่องไม่สำเร็จ: {siteAssetsError}{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={() => setSiteAssetsError(null)}
                >
                  ลองใหม่
                </button>
              </p>
            ) : siteAssetsLoading ? (
              <p className="mt-1 flex items-center gap-2 rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> กำลังโหลดรายการเครื่อง…
              </p>
            ) : siteAssets.length === 0 ? (
              <p className="mt-1 rounded-md border border-dashed border-border px-3 py-3 text-sm text-muted-foreground">
                ไซต์นี้ยังไม่มี Asset
              </p>
            ) : (
              <div className="mt-1 max-h-64 space-y-1.5 overflow-y-auto rounded-md border border-border bg-muted/20 p-2">
                {siteAssets.map((a) => {
                  const checked = a.id in assetSel;
                  return (
                    <div
                      key={a.id}
                      className={cn(
                        "rounded-md border px-2.5 py-2 transition-colors",
                        checked ? "border-primary/40 bg-card" : "border-transparent"
                      )}
                    >
                      <label className="flex cursor-pointer items-center gap-2">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAsset(a.id)}
                          className="h-4 w-4 accent-primary"
                        />
                        <span className="text-sm font-medium">{a.name}</span>
                      </label>
                      {checked ? (
                        <div className="mt-2 flex gap-1 pl-6">
                          {CONDITIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() => setAssetCond(a.id, opt.value)}
                              className={cn(
                                "flex-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors",
                                assetSel[a.id] === opt.value
                                  ? opt.cls
                                  : "border-border bg-card text-muted-foreground hover:bg-muted"
                              )}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
            {form.site_id && siteAssets.length > 0 ? (
              <p className="mt-1 text-xs text-muted-foreground">
                ติ๊กเครื่องที่มีปัญหา แล้วระบุสถานะ (อัปเดตให้ Asset ทันทีเมื่อบันทึก) — ตรวจเพิ่มภายหลังค่อยกลับมาติ๊กเพิ่มได้
              </p>
            ) : null}
          </div>
          <div>
            <Label htmlFor="note">รายละเอียด</Label>
            <Textarea
              id="note"
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          </div>
          <div>
            <Label htmlFor="action">การดำเนินการ</Label>
            <Textarea
              id="action"
              rows={2}
              value={form.action}
              onChange={(e) => setForm({ ...form, action: e.target.value })}
            />
          </div>
          <div>
            <Label>ไฟล์แนบ (รูป / PDF เช่น จดหมายแจ้งซ่อม)</Label>
            {editing
              ? attachments
                  .filter((a) => a.case_id === editing.id)
                  .map((a) => (
                    <div
                      key={a.id}
                      className="mt-1 flex items-center gap-2 rounded-md border border-border bg-muted/30 px-2.5 py-1.5 text-sm"
                    >
                      {a.mime.includes("pdf") ? (
                        <FileText className="h-4 w-4 shrink-0 text-red-500" />
                      ) : (
                        <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <a
                        href={a.url}
                        target="_blank"
                        rel="noreferrer"
                        className="truncate text-primary hover:underline"
                      >
                        {a.name}
                      </a>
                      <button
                        type="button"
                        onClick={() => removeAttachment(a)}
                        className="ml-auto text-muted-foreground hover:text-destructive"
                        title="ลบไฟล์แนบ"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
              : null}
            {newFiles.map((f, i) => (
              <div
                key={`${f.name}-${i}`}
                className="mt-1 flex items-center gap-2 rounded-md border border-dashed border-border px-2.5 py-1.5 text-sm"
              >
                <Paperclip className="h-4 w-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{f.name}</span>
                <span className="text-xs text-muted-foreground">(รออัปโหลด)</span>
                <button
                  type="button"
                  onClick={() => setNewFiles((fs) => fs.filter((_, j) => j !== i))}
                  className="ml-auto text-muted-foreground hover:text-destructive"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-muted-foreground hover:bg-muted">
              <Plus className="h-3.5 w-3.5" /> เลือกไฟล์…
              <input
                type="file"
                multiple
                accept="image/*,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const list = Array.from(e.target.files ?? []);
                  if (list.length) setNewFiles((fs) => [...fs, ...list]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              ยกเลิก
            </Button>
            <Button type="submit" disabled={pending || uploading}>
              {pending || uploading
                ? "กำลังบันทึก…"
                : editing
                  ? "บันทึกการแก้ไข"
                  : "เพิ่มเคส"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
        active
          ? "border-primary bg-primary text-white"
          : "border-border bg-card text-muted-foreground hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}

/** A case's SLA in the list: its priority, and whether it was (or is) on time. */
function SlaCell({
  c,
  respondedAt,
  now,
}: {
  c: Case;
  respondedAt: string | null;
  now: number | null;
}) {
  const meta = slaMeta(c.sla_priority);
  if (!meta) return <span className="text-muted-foreground">—</span>;
  // Until the browser has a clock, an open case shows only its due time.
  const state = now === null && !respondedAt && c.status !== "closed" ? null : slaState(c, respondedAt, now ?? 0);
  return (
    <div className="space-y-1 whitespace-nowrap">
      <div className="flex items-center gap-1">
        <Badge tone={meta.tone}>{meta.value}</Badge>
        {state ? <Badge tone={state.tone}>{state.label}</Badge> : null}
      </div>
      {c.sla_due_at ? (
        <div className="text-xs text-muted-foreground">ภายใน {fmtDateTime(c.sla_due_at)}</div>
      ) : null}
    </div>
  );
}
