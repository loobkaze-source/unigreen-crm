"use client";

import { useId, useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import Image from "next/image";
import { UprightImg } from "@/components/ui/upright-img";
import { WorkOrderReadOnly } from "./work-order-read-only";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Box,
  Building2,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  ImagePlus,
  LifeBuoy,
  Loader2,
  PenLine,
  Printer,
  Repeat,
  MapPin,
  Pencil,
  Phone,
  Plus,
  Images,
  Trash2,
  RotateCw,
  ThumbsDown,
  ThumbsUp,
  TriangleAlert,
  User,
  UserSearch,
  Wrench,
} from "lucide-react";
import type {
  WorkOrder,
  WorkOrderPhoto,
} from "@/lib/database.types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { clampPopover } from "@/components/ui/combobox";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { PhotoViewer } from "@/components/ui/photo-viewer";
import { LinkPending } from "@/components/ui/link-pending";
import { flattenGroups, groupPhotos } from "../photo-groups";
import { createClient } from "@/lib/supabase/client";
import { cn, formatCurrency } from "@/lib/utils";
import { SiteName } from "@/components/app/site-name";
import { shrinkImage } from "@/lib/image";
import { SignaturePad } from "@/components/app/signature-pad";
import { DeclineDialog } from "@/components/app/decline-dialog";
import { RunningSlaBadges } from "@/components/app/running-sla";
import type { RunningSla } from "@/lib/sla";
import {
  DiagnosisCard,
  ServiceReportCard,
  TimeMileageCard,
} from "./service-report-cards";
import { fmtDateTime, fmtTime } from "@/lib/format";
import {
  DECLINABLE_STATUSES,
  WO_STATUSES,
  priorityMeta,
  SEEKING,
  seekingTech,
  statusMeta,
  typeLabel,
  woCode,
} from "../constants";
import { ASSIGNABLE_STATUSES } from "../suggest";
import dynamic from "next/dynamic";
import type { Option, AssetOption } from "../work-order-modal";

// Loaded on demand — keeps the modal out of the detail page's chunk, and its
// pickers' options are fetched when it opens (form-options.ts).
const WorkOrderModal = dynamic(
  () => import("../work-order-modal-loader").then((m) => m.WorkOrderModalLoader),
  { ssr: false }
);
const SuggestModal = dynamic(() => import("../suggest-modal").then((m) => m.SuggestModal), {
  ssr: false,
});
import {
  addWorkOrderPart,
  saveTechnicianRemark,
  saveWorkOrderSignature,
  saveWorkOrderPhotoCaption,
  arrangeWorkOrderPhotos,
  addWorkOrderPhoto,
  deleteWorkOrderPart,
  acceptWorkOrder,
  deleteWorkOrder,
  deleteWorkOrderPhoto,
  rotateWorkOrderPhoto,
  updateWorkOrderStatus,
} from "../actions";

type PhotoWithUrl = WorkOrderPhoto & { url: string };

/** The focus ring the hand-rolled links and buttons on this page share — the
 *  same one <Button> draws. */
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background";

/** …and the one a hand-rolled field shares with <Input>. */
const FIELD_FOCUS =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:border-ring";

/**
 * A link dressed as the secondary <Button>: its height (44px under a thumb),
 * its hover, pressed and focus states. For the header actions that navigate
 * rather than act, so they line up with the real buttons beside them.
 */
const LINK_BUTTON = cn(
  "inline-flex h-(--control-h) shrink-0 items-center gap-2 whitespace-nowrap rounded-md border border-border bg-card px-4 text-sm font-medium shadow-sm transition-colors hover:bg-muted active:bg-border/70",
  FOCUS_RING
);

/**
 * The two things done from the details card on the way to site — ring the
 * contact, open the map — as controls a thumb can hit rather than text links.
 * A block of its own under the text it belongs to, only as wide as its label.
 */
const INFO_ACTION = cn(
  "mt-1.5 flex h-(--control-h) w-fit max-w-full items-center gap-1.5 rounded-md border border-border bg-card px-3 text-sm font-medium text-primary shadow-sm transition-colors hover:bg-muted active:bg-border/70",
  FOCUS_RING
);

/** A machine on the job, as a pill. `anywhere`: a serial number has no spaces
 *  to wrap at, and a pill does not shrink below its longest word otherwise. */
const ASSET_PILL =
  "inline-flex max-w-full items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-xs text-accent-foreground [overflow-wrap:anywhere]";

/**
 * A control laid over a photo tile. 36px to look at, so three of them leave
 * most of the photo showing; under a thumb the tap area reaches 4px further
 * on every side (44px, out to the tile's own edge), so a tap meant for the
 * control does not open the photo underneath it.
 */
const TILE_BUTTON = cn(
  "relative flex h-7 w-7 items-center justify-center rounded-md bg-black/55 pointer-coarse:h-9 pointer-coarse:w-9 text-white transition-colors hover:bg-black/70 active:bg-black/80",
  "pointer-coarse:before:absolute pointer-coarse:before:-inset-1 pointer-coarse:before:content-['']",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
);

/**
 * What a heading is usually called. "เพิ่มหัวข้อ" hands over the first one not
 * already on the job, so the order is not alphabetical or thematic — it is
 * how often a heading is wanted. The permit, the before and the after come
 * first because almost every job has exactly those three; everything after is
 * reached by tapping again or by opening the list on the box itself.
 */
const SECTION_IDEAS = [
  "WCF/PTW/JHA and job plans",
  "Picture before Work",
  "Picture of Work Complete",
  "Picture of Defect",
  "Picture during Work",
  "Picture of Parts Replaced",
  "Equipment Nameplate / Serial No.",
  "Test / Calibration Result",
  "Housekeeping / Site Cleared",
];

/** A catalogue item (คลังอะไหล่) a part line can be picked from. */
type CatalogItem = {
  id: string;
  sku: string | null;
  name: string;
  unit: string | null;
  price: number | string | null;
  category: string | null;
};

type PartRow = {
  id: string;
  name: string;
  qty: number;
  equipment_id: string | null;
  unit: string | null;
  unit_price: number | null;
  source: string | null;
};

/**
 * A transition that remembers which control started it, so only that control
 * shows itself waiting. `pending` stays true until the refresh the action asked
 * for has landed — which is the moment the new row is actually on screen, not
 * the moment the server replied.
 */
function useBusyTransition() {
  const [pending, startTransition] = useTransition();
  const [running, setRunning] = useState<string | null>(null);
  return {
    run(name: string, fn: () => Promise<void>) {
      setRunning(name);
      startTransition(fn);
    },
    busy: (name: string) => pending && running === name,
  };
}

export function WorkOrderDetail({
  changeLog,
  workOrder,
  photos,
  parts,
  catalog = [],
  technicians,
  assets,
  contractName,
  caseName,
  sla = null,
  assetIds,
  crewIds,
  faultCodes,
  repairCodes,
  causeTags,
  orgId,
  signatureUrl,
  canEdit = true,
  viewOnly = false,
  canApprove = false,
  canAccept = false,
  canAcceptFor = false,
  acceptedForBy = null,
  declined = null,
  backHref = "/work-orders",
  backLabel = "กลับไปใบงาน",
  technicianName,
  teamName,
  companyName,
  site,
  clashes,
  contactName,
  contactPhone,
}: {
  /** The record's own history, rendered on the server and handed in. */
  changeLog?: React.ReactNode;
  workOrder: WorkOrder;
  photos: PhotoWithUrl[];
  parts: PartRow[];
  /** คลังอะไหล่: the products the material and store cards can pick from. */
  catalog?: CatalogItem[];
  technicians: Option[];
  /** This job's own assets — not the org's register. */
  assets: AssetOption[];
  /** The contract or case the job answers, as the pickers name them. */
  contractName?: string;
  caseName?: string;
  /** The case's SLA while its clock runs and the job is still หาช่าง. */
  sla?: RunningSla | null;
  assetIds: string[];
  /** Technicians recorded as having been on site. */
  crewIds: string[];
  /** Codes already used on other jobs, offered in the two pickers. */
  faultCodes: string[];
  repairCodes: string[];
  causeTags: string[];
  orgId: string;
  /** The customer's signature for this job, once there is one. */
  signatureUrl: string | null;
  /** Field technicians work the job but never restructure or remove it. */
  canEdit?: boolean;
  /** On the job's crew without leading it (ลูกทีม): sees it all, changes nothing. */
  viewOnly?: boolean;
  /** An admin or dispatcher: signs a job at ตรวจสอบ off as เสร็จสิ้น. */
  canApprove?: boolean;
  /** The signed-in user is this job's technician, so may press รับงาน. */
  canAccept?: boolean;
  /** An admin or dispatcher, not this job's technician: may press it for them. */
  canAcceptFor?: boolean;
  /** Who pressed รับงาน for the technician; null when they did it themselves. */
  acceptedForBy?: string | null;
  /** The last technician turned this job down and it has nobody yet. */
  declined?: { by: string; at: string; reason: string } | null;
  /** Where "back" goes — a field technician can't reach the work-order list. */
  backHref?: string;
  backLabel?: string;
  technicianName?: string;
  /** The team the job was given to; technicianName then leads it. */
  teamName?: string;
  companyName?: string;
  /** The site the job is linked to, if it is linked to one. */
  site: { id: string; name: string; address: string | null; mapUrl: string | null } | null;
  /** Anything this job's people are also down for that day. */
  clashes: { label: string; href: string }[];
  contactName?: string;
  contactPhone?: string;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  // Which photo the full-screen viewer is showing (null = closed). Held as the
  // photo's id, not its index: a delete or reorder while the viewer is open
  // must not silently slide it onto a different photo.
  const [viewerId, setViewerId] = useState<string | null>(null);

  const [remark, setRemark] = useState(workOrder.technician_remark ?? "");
  function submitRemark() {
    run("remark", async () => {
      const res = await saveTechnicianRemark(workOrder.id, remark);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  const [uploading, setUploading] = useState(false);
  /** What the upload is doing right now — shrinking, or how far through. */
  const [uploadNote, setUploadNote] = useState("");
  const { run, busy } = useBusyTransition();
  const fileRef = useRef<HTMLInputElement>(null);
  /** The heading the file picker was opened from; read when the files land. */
  const pendingSection = useRef("");
  /** So only the heading being added to shows the spinner, not all of them. */
  const [uploadingTo, setUploadingTo] = useState<string | null>(null);

  /** The assets on this job, in the order the picker lists them. Memoized:
   *  this page re-renders per keystroke in the remark box. */
  const linkedAssets = useMemo(() => {
    const ids = new Set(assetIds);
    return assets.filter((a) => ids.has(a.id));
  }, [assets, assetIds]);

  const s = statusMeta(workOrder.status);
  const p = priorityMeta(workOrder.priority);

  // A job carries its own copy of the address for a one-off place; most leave it
  // blank and mean the site's.
  const address = workOrder.site_address || site?.address || null;
  const mapHref =
    workOrder.site_map_url ||
    site?.mapUrl ||
    (address
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
      : null);

  function changeStatus(status: string) {
    // Someone is turning it down: which technician and why goes on record.
    if (status === "declined" && workOrder.technician_id && DECLINABLE_STATUSES.includes(workOrder.status)) {
      setDeclining(true);
      return;
    }
    run("status", async () => {
      const res = await updateWorkOrderStatus(
        workOrder.id,
        status as WorkOrder["status"]
      );
      if (!res.ok) alert(res.error);
      // Refresh on failure too, so the controlled Select resyncs to the
      // server state instead of keeping the failed value.
      router.refresh();
    });
  }
  function accept() {
    if (
      !canAccept &&
      !confirm(`รับงาน ${woCode(workOrder)} แทน ${technicianName ?? "ช่าง"}? ระบบจะบันทึกว่าคุณเป็นผู้กดรับแทน`)
    )
      return;
    run("accept", async () => {
      const res = await acceptWorkOrder(workOrder.id);
      if (!res.ok) alert(res.error);
      router.refresh();
    });
  }
  function removeWorkOrder() {
    if (!confirm(`ลบใบสั่งงาน "${woCode(workOrder)} ${workOrder.title}"?`))
      return;
    run("delete", async () => {
      const res = await deleteWorkOrder(workOrder.id);
      if (!res.ok) alert(res.error);
      else router.push("/work-orders");
    });
  }


  async function uploadFiles(files: FileList | null, section: string) {
    if (!files || files.length === 0) return;
    const chosen = Array.from(files);
    setUploading(true);
    setUploadingTo(section);
    setUploadNote(chosen.length > 1 ? `กำลังย่อรูป ${chosen.length} รูป…` : "กำลังย่อรูป…");

    // try/finally: a thrown network error on flaky site data must not leave
    // the button stuck on "กำลังอัปโหลด…" until a full page reload.
    try {
      // Shrunk before it goes anywhere: a camera photo is several MB and
      // nothing in the app ever shows one larger than 1,600px.
      const ready = await Promise.all(chosen.map((f) => shrinkImage(f)));

      let done = 0;
      setUploadNote(`กำลังอัปโหลด 0/${ready.length}`);
      const supabase = createClient();
      // Upload all files in parallel; collect failures into one alert.
      const errors = (
        await Promise.all(
          ready.map(async (file, i) => {
            try {
              const ext = file.name.split(".").pop() || "jpg";
              const rand = Math.random().toString(36).slice(2, 8);
              const path = `${orgId}/${workOrder.id}/${Date.now()}-${rand}.${ext}`;
              const { error } = await supabase.storage
                .from("wo-photos")
                .upload(path, file, { cacheControl: "3600", upsert: false });
              if (error) return `${chosen[i].name}: ${error.message}`;
              const res = await addWorkOrderPhoto(workOrder.id, path, section);
              return res.ok ? null : `${chosen[i].name}: ${res.error}`;
            } catch (e) {
              return `${chosen[i].name}: ${e instanceof Error ? e.message : "อัปโหลดล้มเหลว"}`;
            } finally {
              done++;
              setUploadNote(`กำลังอัปโหลด ${done}/${ready.length}`);
            }
          })
        )
      ).filter(Boolean);
      if (errors.length > 0) alert("อัปโหลดไม่สำเร็จบางไฟล์:\n" + errors.join("\n"));
    } catch (e) {
      alert("อัปโหลดไม่สำเร็จ: " + (e instanceof Error ? e.message : "ลองใหม่อีกครั้ง"));
    } finally {
      setUploading(false);
      setUploadingTo(null);
      setUploadNote("");
      if (fileRef.current) fileRef.current.value = "";
    }
    // The draft heading is not cleared here: it disappears on its own once the
    // refresh brings back a photo carrying that name, so the heading never
    // blinks out of the card between the upload landing and the page catching
    // up — and it stays put if the upload failed.
    router.refresh();
  }

  /**
   * How the photos are arranged: the order they read in, and the heading each
   * one falls under. Held here so a drag lands under the finger and the server
   * catches up. Reset whenever the set of photos changes — one arrived, one
   * went — but not when only the arrangement does, which is the refresh that
   * follows a drag of our own.
   */
  const serverArrangement = () =>
    photos.map((p) => ({ id: p.id, section: p.section ?? "" }));
  const [arrangement, setArrangement] = useState(serverArrangement);
  const [arrangeKey, setArrangeKey] = useState(() => photos.map((p) => p.id).join(","));
  const serverKey = photos.map((p) => p.id).join(",");
  if (arrangeKey !== serverKey) {
    setArrangeKey(serverKey);
    setArrangement(serverArrangement());
  }

  const byId = useMemo(() => new Map(photos.map((p) => [p.id, p])), [photos]);
  /** The flat list the viewer and the ◀▶ buttons walk, headings ignored. */
  const shownPhotos = arrangement
    .map((a) => byId.get(a.id))
    .filter((p): p is PhotoWithUrl => !!p);
  /**
   * Headings a technician has typed but not yet filled. They live only here:
   * a heading becomes real the moment a photo is uploaded under it, and an
   * empty one is worth no trip to the server.
   */
  const [draftSections, setDraftSections] = useState<string[]>([]);
  const groups = useMemo(() => {
    const real = groupPhotos(arrangement).map((g) => ({
      name: g.name,
      ids: g.photos.map((p) => p.id),
    }));
    const drafts = draftSections
      .filter((name) => !real.some((g) => g.name === name.trim()))
      .map((name) => ({ name, ids: [] as string[] }));
    // Something to hang the first upload on when the job has no photos yet.
    return real.length + drafts.length ? [...real, ...drafts] : [{ name: "", ids: [] }];
  }, [arrangement, draftSections]);

  const dragId = useRef<string | null>(null);
  /** The photo in the air, dimmed where it came from. */
  const [draggingId, setDraggingId] = useState<string | null>(null);
  /**
   * Where it would land if let go now: the heading lit up, and the photo it
   * would take the place of ringed — `tile` null means the end of that heading.
   */
  const [dropAt, setDropAt] = useState<{ group: number; tile: string | null } | null>(null);
  function endDrag() {
    dragId.current = null;
    setDraggingId(null);
    setDropAt(null);
  }
  /** The photo tile under the pointer, if it is over one rather than a gap. */
  const tileUnder = (target: EventTarget) =>
    (target as HTMLElement).closest<HTMLElement>("[data-photo-id]")?.dataset.photoId ?? null;

  function saveArrangement(next: { id: string; section: string }[]) {
    // Pull equal headings together before saving, so a photo dropped under a
    // heading that already exists elsewhere joins it instead of starting a
    // second one with the same name.
    const tidy = flattenGroups(next);
    setArrangement(tidy);
    run("photoOrder", async () => {
      try {
        const res = await arrangeWorkOrderPhotos(workOrder.id, tidy);
        if (!res.ok) {
          alert(res.error);
          // Roll back — the photo set didn't change, so the render-phase
          // resync above would never fire on its own and the grid would keep
          // an arrangement the server rejected forever.
          setArrangement(serverArrangement());
        }
      } catch {
        alert("บันทึกลำดับรูปไม่สำเร็จ — ลองใหม่อีกครั้ง");
        setArrangement(serverArrangement());
      }
      router.refresh();
    });
  }

  /**
   * Put one photo at one place under one heading — every move on this card
   * goes through here.
   *
   * Written against the groups rather than the flat list, because a heading
   * with nothing under it has no place in the flat list at all, and moving a
   * photo *into* an empty heading was the one thing that could not be
   * expressed. Here it is just an index in an empty array.
   */
  function moveTo(id: string, groupIndex: number, at: number) {
    const target = groups[groupIndex];
    if (!target) return;
    const from = groups.find((g) => g.ids.includes(id));
    const next = groups.map((g) => ({ name: g.name, ids: g.ids.filter((x) => x !== id) }));
    next[groupIndex].ids.splice(at, 0, id);
    // The heading a photo just left keeps its place on the card rather than
    // vanishing with its last picture — the technician is mid-sort, and a
    // heading that disappears while being emptied reads as a bug.
    if (from && from.ids.length === 1 && from.name && from.name !== target.name) {
      setDraftSections((d) => (d.includes(from.name) ? d : [...d, from.name]));
    }
    saveArrangement(
      next.flatMap((g) => g.ids.map((photoId) => ({ id: photoId, section: g.name })))
    );
  }

  /**
   * Drop `dragged` where `targetId` currently sits — and under the heading
   * that photo lives beneath, because moving a photo into a group is the same
   * gesture as moving it next to the photos already in one.
   */
  function dropOn(targetId: string) {
    const from = dragId.current;
    dragId.current = null;
    if (!from || from === targetId) return;
    const gi = groups.findIndex((g) => g.ids.includes(targetId));
    if (gi < 0) return;
    const ids = groups[gi].ids.filter((x) => x !== from);
    moveTo(from, gi, ids.indexOf(targetId));
  }

  /** Dropped on the heading itself, or on the space under an empty one. */
  function dropInSection(groupIndex: number) {
    const from = dragId.current;
    dragId.current = null;
    if (!from) return;
    moveTo(from, groupIndex, groups[groupIndex].ids.filter((x) => x !== from).length);
  }

  /**
   * The same move for a thumb: dragging works on a mouse, not on the phone
   * these were taken on. A step off the end of a heading carries the photo
   * into the next one — empty or not — which is how a photo filed under the
   * wrong heading gets out again without a mouse.
   */
  function nudge(id: string, delta: number) {
    const gi = groups.findIndex((g) => g.ids.includes(id));
    if (gi < 0) return;
    const within = groups[gi].ids.indexOf(id) + delta;
    if (within >= 0 && within < groups[gi].ids.length) return moveTo(id, gi, within);
    const gj = gi + delta;
    if (gj < 0 || gj >= groups.length) return;
    moveTo(id, gj, delta > 0 ? 0 : groups[gj].ids.filter((x) => x !== id).length);
  }

  /**
   * Swap a heading with the one above or below it, its photos travelling with
   * it — "Picture before Work" belongs ahead of "Picture of Work Complete" on
   * the report. A heading's place is where its first photo sits, so only
   * headings with photos can move; an empty one has no place to save yet and
   * waits at the bottom until something is put in it.
   */
  function moveSection(from: number, to: number) {
    if (from === to) return;
    if (!groups[from]?.ids.length || !groups[to]?.ids.length) return;
    const next = [...groups];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    saveArrangement(
      next.flatMap((g) => g.ids.map((photoId) => ({ id: photoId, section: g.name })))
    );
  }

  /**
   * A new heading, named for you. Handing over an empty box would ask a
   * technician on a roof to think of a word; the first unused suggestion is
   * almost always the word they wanted, and it is one tap to change.
   */
  function addSection() {
    const used = new Set(groups.map((g) => g.name.trim()));
    const fresh =
      SECTION_IDEAS.find((n) => !used.has(n)) ?? `หัวข้อที่ ${groups.length + 1}`;
    setDraftSections((d) => [...d, fresh]);
  }

  /** Rename one heading — every photo under it moves with the name. */
  function renameSection(from: string, to: string) {
    // Trimmed on the way in, because every comparison downstream — which draft
    // has become real, which photos belong to this heading — is by name.
    const name = to.trim();
    if (from.trim() === name) return;
    setDraftSections((d) => d.map((n) => (n === from ? name : n)));
    if (!arrangement.some((a) => a.section === from)) return;
    saveArrangement(
      arrangement.map((a) => (a.section === from ? { ...a, section: name } : a))
    );
  }

  const [signing, setSigning] = useState(false);
  /** Same route as a photo: the drawing goes straight to storage from here. */
  async function saveSignature(png: Blob, signedBy: string) {
    try {
      const rand = Math.random().toString(36).slice(2, 8);
      const path = `${orgId}/${workOrder.id}/signature-${Date.now()}-${rand}.png`;
      const { error } = await createClient()
        .storage.from("wo-photos")
        .upload(path, png, { cacheControl: "3600", upsert: false });
      if (error) return alert(`บันทึกลายเซ็นไม่สำเร็จ: ${error.message}`);
      const res = await saveWorkOrderSignature(workOrder.id, path, signedBy);
      if (!res.ok) return alert(res.error);
      setSigning(false);
      router.refresh();
    } catch (e) {
      alert("บันทึกลายเซ็นไม่สำเร็จ: " + (e instanceof Error ? e.message : "ลองใหม่อีกครั้ง"));
    }
  }

  // Turned on the tap, saved behind it: the next tap must not wait.
  const [turned, setTurned] = useState<Record<string, number>>({});
  const [, startTurn] = useTransition();
  const turnsOf = (ph: PhotoWithUrl) => turned[ph.id] ?? ph.rotation ?? 0;
  function rotatePhoto(ph: PhotoWithUrl) {
    const next = (turnsOf(ph) + 1) % 4;
    setTurned((t) => ({ ...t, [ph.id]: next }));
    startTurn(async () => {
      const res = await rotateWorkOrderPhoto(ph.id, next, workOrder.id);
      if (!res.ok) {
        setTurned((t) => ({ ...t, [ph.id]: ph.rotation ?? 0 }));
        alert(res.error);
      }
    });
  }

  function removePhoto(ph: PhotoWithUrl) {
    if (!confirm("ลบรูปนี้?")) return;
    run(`photo-${ph.id}`, async () => {
      const res = await deleteWorkOrderPhoto(ph.id, workOrder.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  return (
    <div>
      {/* Deliberately loud: on a phone this is the only way out of the job,
          and a muted text link was easy to miss. */}
      <Link
        href={backHref}
        className={cn(
          "mb-4 inline-flex h-11 items-center gap-2 rounded-lg border border-border bg-card px-4 text-sm font-semibold shadow-sm transition-colors hover:border-primary hover:text-primary active:bg-muted",
          FOCUS_RING
        )}
      >
        <LinkPending className="h-4.5 w-4.5">
          <ArrowLeft className="h-4.5 w-4.5" />
        </LinkPending>
        {backLabel}
      </Link>

      {/* Header. One column until lg: the actions are a status box and up to
          four buttons, and beside the title on a tablet they left it a sliver. */}
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0 lg:flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="whitespace-nowrap font-mono text-sm text-muted-foreground">
              {woCode(workOrder)}
            </span>
            <Badge tone={s.tone}>{s.label}</Badge>
            {seekingTech(workOrder) ? (
              <Badge tone={SEEKING.tone}>{SEEKING.label}</Badge>
            ) : null}
            <RunningSlaBadges sla={sla} />
            <Badge tone={p.tone}>{p.label}</Badge>
          </div>
          <h1 className="mt-1 break-words text-xl font-bold tracking-tight">
            {workOrder.title}
          </h1>
          {workOrder.technician_id ? (
            <p className="mt-1 text-xs text-muted-foreground">
              {workOrder.accepted_at
                ? `${acceptedForBy ? `รับงานแล้ว · ${acceptedForBy} กดรับแทนช่าง` : "ช่างรับงานแล้ว"} · ${fmtDateTime(workOrder.accepted_at)}`
                : "รอช่างกดรับงาน"}
            </p>
          ) : null}
          {/* The job's own technician, not yet accepted: the one thing to do
              on arriving from a notification, so it sits above everything. */}
          {canAccept &&
          DECLINABLE_STATUSES.includes(workOrder.status) ? (
            // Taller and larger under a thumb than any other button here: it
            // is answered one-handed, in sunlight, straight off a notification.
            <div className="mt-3 flex gap-2">
              {!workOrder.accepted_at ? (
                <Button
                  size="lg"
                  onClick={accept}
                  disabled={busy("accept")}
                  className="flex-[2] sm:flex-none pointer-coarse:h-12 pointer-coarse:text-base"
                >
                  {busy("accept") ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <ThumbsUp className="h-5 w-5" />
                  )}
                  {busy("accept") ? "กำลังบันทึก…" : "รับงาน"}
                </Button>
              ) : null}
              {/* Turning it down needs a reason, asked for in the dialog. */}
              <Button
                size="lg"
                variant="secondary"
                onClick={() => setDeclining(true)}
                className="flex-1 text-destructive sm:flex-none pointer-coarse:h-12 pointer-coarse:text-base"
              >
                <ThumbsDown className="h-5 w-5" />
                ปฏิเสธ
              </Button>
            </div>
          ) : null}
          {/* For the technician who said yes by phone. One who said no is
              recorded by setting the status to ปฏิเสธงาน. */}
          {canAcceptFor && !workOrder.accepted_at && seekingTech(workOrder) ? (
            <Button
              variant="secondary"
              onClick={accept}
              disabled={busy("accept")}
              className="mt-3"
            >
              {busy("accept") ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <ThumbsUp className="h-4 w-4" />
              )}
              {busy("accept") ? "กำลังบันทึก…" : "รับงานแทนช่าง"}
            </Button>
          ) : null}
          {viewOnly ? (
            <p className="mt-3 rounded-md border border-border bg-muted/50 px-3 py-2 text-sm">
              คุณไปงานนี้ในฐานะลูกทีม ดูข้อมูลได้อย่างเดียว
              {technicianName ? ` — ${technicianName} เป็นหัวหน้างาน ผู้บันทึกและปิดงาน` : ""}
            </p>
          ) : null}
          {declined ? (
            <div className="mt-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm">
              <div className="break-words font-medium text-destructive">
                {declined.by} ปฏิเสธงาน ·{" "}
                <span className="whitespace-nowrap">{fmtDateTime(declined.at)}</span>
              </div>
              <div className="mt-0.5 break-words">เหตุผล: {declined.reason}</div>
              <div className="mt-0.5 text-xs text-muted-foreground">ต้องมอบหมายช่างคนใหม่</div>
            </div>
          ) : null}
          <DeclineDialog
            job={declining ? { id: workOrder.id, label: `${woCode(workOrder)} · ${workOrder.title}` } : null}
            technicianName={canAccept ? undefined : (technicianName ?? "ช่าง")}
            onClose={() => setDeclining(false)}
            onDeclined={() => {
              // The job is no longer theirs, so this page would now refuse them.
              if (canAccept) return router.push(backHref);
              setDeclining(false);
              router.refresh();
            }}
          />
        </div>
        {/* flex-wrap: on a phone this row is a status box and two or three
            buttons, and squeezing them into one line is what broke the print
            button's label across two. They drop to the next line instead.
            The status box takes the first line to itself there. */}
        <div className="flex flex-wrap items-center gap-2 lg:max-w-[60%] lg:justify-end">
          {viewOnly ? null : (
          <Select
            value={workOrder.status}
            onChange={(e) => changeStatus(e.target.value)}
            aria-label="สถานะใบงาน"
            className="w-full sm:w-44"
          >
            {WO_STATUSES.filter(
              // Only an admin or dispatcher signs a job off; for anyone else closing it is ตรวจสอบ.
              (st) => st.value !== "completed" || canApprove || workOrder.status === "completed"
            ).map((st) => (
              <option key={st.value} value={st.value}>
                {st.label}
              </option>
            ))}
          </Select>
          )}
          <Link
            // ?print=1 opens the browser's save sheet as soon as the sheet has
            // rendered, so this is one tap from here to a PDF rather than three.
            href={`/work-orders/${workOrder.id}/report?print=1`}
            className={LINK_BUTTON}
          >
            <LinkPending>
              <Printer className="h-4 w-4" />
            </LinkPending>
            บันทึก PDF
          </Link>
          <PhotoFileButton
            workOrderId={workOrder.id}
            groups={groups.filter((g) => g.ids.length > 0)}
          />
          {canEdit ? (
            <>
              <Button variant="secondary" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> แก้ไข
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={removeWorkOrder}
                disabled={busy("delete")}
                aria-label="ลบใบสั่งงาน"
                title="ลบใบสั่งงาน"
              >
                {busy("delete") ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4 text-destructive" />
                )}
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* Details */}
      <Card className="mb-4 sm:mb-6">
        <CardContent className="grid grid-cols-1 gap-x-8 gap-y-4 p-(--card-pad) sm:grid-cols-2">
          <Info icon={Wrench} label="ประเภทงาน" value={typeLabel(workOrder.type)} />
          <Info
            icon={User}
            label="ช่างผู้รับผิดชอบ"
            value={
              <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <span className="min-w-0 break-words">
                  {[technicianName || "ยังไม่มอบหมาย", teamName].filter(Boolean).join(" · ")}
                </span>
                {canEdit && !viewOnly && ASSIGNABLE_STATUSES.includes(workOrder.status) ? (
                  <button type="button" onClick={() => setSuggesting(true)} className={cn(INFO_ACTION, "mt-0")}>
                    <UserSearch className="h-4 w-4 shrink-0" />
                    แนะนำช่าง
                  </button>
                ) : null}
              </span>
            }
          />
          <Info icon={Building2} label="ลูกค้า" value={companyName || "—"} />
          {/* Which agreement or report the job answers — one or the other. */}
          {workOrder.contract_id ? (
            <Info
              icon={Repeat}
              label="สัญญาบริการ"
              value={contractName || "—"}
            />
          ) : workOrder.case_id ? (
            <Info
              icon={LifeBuoy}
              label="เคสที่เกี่ยวข้อง"
              value={
                // As with the site below: not a page a field technician can open.
                canEdit && caseName ? (
                  <Link
                    href={`/cases/${workOrder.case_id}`}
                    className={cn(
                      "rounded-sm text-primary hover:underline active:opacity-70 pointer-coarse:-my-1.5 pointer-coarse:inline-block pointer-coarse:py-3",
                      FOCUS_RING
                    )}
                  >
                    {caseName}
                  </Link>
                ) : (
                  caseName || "—"
                )
              }
            />
          ) : null}
          <Info
            icon={User}
            label="ผู้ติดต่อ"
            value={
              contactName ? (
                <>
                  {contactName}
                  {/* The name is what identifies the person; the number is
                      what you do about it, so it is a button that rings them
                      rather than digits to copy out with one hand. */}
                  {contactPhone ? (
                    <a href={`tel:${contactPhone}`} className={INFO_ACTION}>
                      <Phone className="h-4 w-4 shrink-0" />
                      <span className="whitespace-nowrap">{contactPhone}</span>
                    </a>
                  ) : null}
                </>
              ) : (
                "—"
              )
            }
          />
          <Info
            icon={CalendarClock}
            label="นัดหมาย"
            value={
              workOrder.scheduled_start
                ? fmtDateTime(workOrder.scheduled_start) +
                  (workOrder.scheduled_end
                    ? ` – ${fmtTime(workOrder.scheduled_end)}`
                    : "")
                : "ยังไม่นัดหมาย"
            }
          />
          <div className="flex items-start gap-2">
            <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <div className="text-xs text-muted-foreground">ไซต์งาน</div>
              {site ? (
                <div className="break-words text-sm">
                  {/* Field technicians can't open the site's own page. */}
                  {canEdit ? (
                    <Link
                      href={`/sites/${site.id}`}
                      // A 44px target under a thumb. The negative margin takes
                      // back part of the padding, so the name does not drift
                      // away from its label and the address under it.
                      className={cn(
                        "rounded-sm text-primary hover:underline active:opacity-70 pointer-coarse:-my-1.5 pointer-coarse:inline-block pointer-coarse:py-3",
                        FOCUS_RING
                      )}
                    >
                      <SiteName stored={site.name} />
                    </Link>
                  ) : (
                    <SiteName stored={site.name} />
                  )}
                </div>
              ) : null}
              {address && address !== site?.name ? (
                <div
                  className={cn(
                    "whitespace-pre-line break-words",
                    site ? "text-xs text-muted-foreground" : "text-sm"
                  )}
                >
                  {address}
                </div>
              ) : site ? null : (
                <div className="text-sm">—</div>
              )}
              {mapHref ? (
                <a href={mapHref} target="_blank" rel="noreferrer" className={INFO_ACTION}>
                  <MapPin className="h-4 w-4 shrink-0" />
                  เปิดแผนที่
                </a>
              ) : null}
            </div>
          </div>
          {/* The machines the job is about. They arrive from the case that
              raised it, and a technician who cannot see them here has to open
              the edit form to find out what they are going to. */}
          {linkedAssets.length ? (
            <div className="min-w-0 sm:col-span-2">
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Box className="h-4 w-4 shrink-0" /> เครื่องที่มีปัญหา ({linkedAssets.length})
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1.5 pointer-coarse:gap-2">
                {linkedAssets.map((a) =>
                  // Field technicians can't open the asset's own page (it
                  // sends them back to their job list), so for them the
                  // machine is a name, not a link.
                  canEdit ? (
                    <Link
                      key={a.id}
                      href={`/assets/${a.id}`}
                      className={cn(
                        ASSET_PILL,
                        "transition-colors hover:bg-muted active:bg-border/70 pointer-coarse:min-h-10 pointer-coarse:px-3.5 pointer-coarse:text-sm",
                        FOCUS_RING
                      )}
                    >
                      {a.name}
                    </Link>
                  ) : (
                    <span key={a.id} className={ASSET_PILL}>
                      {a.name}
                    </span>
                  )
                )}
              </div>
            </div>
          ) : null}
          {workOrder.description ? (
            // min-w-0 + break-words: a pasted map or Drive link has nowhere to
            // wrap, and one of them here widens the card past the phone screen.
            <div className="min-w-0 sm:col-span-2">
              <div className="text-xs text-muted-foreground">รายละเอียด</div>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-sm">
                {workOrder.description}
              </p>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {clashes.length ? (
        <div className="mb-4 flex items-start gap-2 rounded-lg border border-destructive/40 bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-400">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0">
            <div className="font-medium">ช่างถูกจองซ้อนกันในวันเดียวกัน</div>
            <ul className="mt-0.5 space-y-0.5 text-xs">
              {clashes.map((c) => (
                <li key={c.href + c.label}>
                  {/* Underlined at rest: in a block of red text nothing else
                      says these lines can be opened. */}
                  <Link
                    href={c.href}
                    className={cn(
                      "block truncate rounded-sm underline underline-offset-2 hover:no-underline active:opacity-70 pointer-coarse:py-3.5",
                      FOCUS_RING
                    )}
                  >
                    {c.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}

      {viewOnly ? (
        <WorkOrderReadOnly
          workOrder={workOrder}
          crew={[...new Set([workOrder.technician_id, ...crewIds])]
            .map((id) => technicians.find((t) => t.id === id)?.name)
            .filter((n): n is string => !!n)}
          parts={parts}
          photoGroups={groups.map((g) => ({
            name: g.name,
            photos: g.ids.map((id) => byId.get(id)).filter((ph) => ph !== undefined),
          }))}
          onOpenPhoto={setViewerId}
          signatureUrl={signatureUrl}
        />
      ) : (
      <div className="grid grid-cols-1 gap-4 sm:gap-6 lg:grid-cols-2">
        {/* The paper report's own head: its number, the customer's, and the
            boxes ticked down items 6–14. */}
        <ServiceReportCard workOrder={workOrder} onSaved={() => router.refresh()} />
        <TimeMileageCard workOrder={workOrder} onSaved={() => router.refresh()} />

        {/* How it was closed: the two codes, the two explanations, the crew. */}
        <div className="lg:col-span-2">
          <DiagnosisCard
            workOrder={workOrder}
            technicians={technicians}
            crewIds={crewIds}
            faultCodes={faultCodes}
            repairCodes={repairCodes}
            causeTags={causeTags}
            onSaved={() => router.refresh()}
          />
        </div>

        {/* Materials used on the job, and anything drawn from company stock.
            Same shape, same totals — one component, two sources. */}
        <PartsCard
          title="วัสดุที่ใช้"
          emptyText="ยังไม่มีวัสดุที่ใช้ในงานนี้"
          source="material"
          parts={parts.filter((p) => p.source !== "store" && p.source !== "labor")}
          linkedAssets={linkedAssets}
          workOrderId={workOrder.id}
          onChanged={() => router.refresh()}
        />

        <PartsCard
          title="ของที่เบิกจาก store"
          emptyText="ยังไม่มีการเบิกของจาก store สำหรับงานนี้"
          source="store"
          catalog={catalog}
          parts={parts.filter((p) => p.source === "store")}
          linkedAssets={linkedAssets}
          workOrderId={workOrder.id}
          onChanged={() => router.refresh()}
        />

        {/* ค่าแรง/LABOR CHARGE — priced the same way, so the same card. */}
        <PartsCard
          title="ค่าแรง"
          emptyText="ยังไม่ได้คิดค่าแรงสำหรับงานนี้"
          source="labor"
          namePlaceholder="รายละเอียด เช่น ค่าแรงช่าง 2 คน"
          qtyPlaceholder="ชม."
          unitPlaceholder="หน่วย เช่น ชม."
          pricePlaceholder="ราคาต่อชั่วโมง (บาท)"
          perUnit="ชม."
          parts={parts.filter((p) => p.source === "labor")}
          linkedAssets={linkedAssets}
          workOrderId={workOrder.id}
          onChanged={() => router.refresh()}
        />

        {/* Item 15 on the paper report — what the technician actually did. The
            dispatcher's brief is `description`, shown in the details above. */}
        <Card>
          <CardHeader>
            <CardTitle>รายละเอียดงานที่ทำ (ช่างบันทึก)</CardTitle>
          </CardHeader>
          <CardContent>
            <Textarea
              rows={4}
              value={remark}
              onChange={(e: React.ChangeEvent<HTMLTextAreaElement>) => setRemark(e.target.value)}
              placeholder="บันทึกสิ่งที่พบหน้างาน อาการ วิธีแก้ ข้อควรระวังครั้งหน้า…"
            />
            <div className="mt-2 flex items-center justify-end gap-2">
              {remark !== (workOrder.technician_remark ?? "") ? (
                <span className="text-xs text-muted-foreground">ยังไม่ได้บันทึก</span>
              ) : null}
              <Button
                variant="secondary"
                onClick={submitRemark}
                disabled={busy("remark") || remark === (workOrder.technician_remark ?? "")}
              >
                {busy("remark") ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {busy("remark") ? "กำลังบันทึก…" : "บันทึกหมายเหตุ"}
              </Button>
            </div>
          </CardContent>
        </Card>

        {/* Photos, gathered under the headings they print under. */}
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle>รูปหน้างาน</CardTitle>
            <Button variant="secondary" size="sm" onClick={addSection}>
              <Plus className="h-4 w-4" /> เพิ่มหัวข้อ
            </Button>
            {/* One picker for every heading; which one asked is held in a ref
                because the change event fires long after the click. */}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => uploadFiles(e.target.files, pendingSection.current)}
            />
          </CardHeader>
          <CardContent className="space-y-6">
            {groups.map((g, gi) => (
              <section
                key={g.name || `--untitled-${gi}`}
                // The negative margin gives the drop highlight room to show
                // without shifting anything when it switches on.
                className={cn(
                  "-m-1.5 space-y-2 rounded-lg p-1.5 transition-colors",
                  dropAt?.group === gi && "bg-primary/5 ring-2 ring-primary/40"
                )}
                // The whole heading takes a drop, so a photo can be dragged
                // into one that has nothing in it yet — there is no thumbnail
                // to aim at there. One handler for the heading and its tiles:
                // the tile under the pointer, if any, is where it lands.
                onDragOver={(e) => {
                  // Only our own photos: a file dragged in from the desktop
                  // is left to the browser, as before.
                  if (!dragId.current) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  const tile = tileUnder(e.target);
                  if (dropAt?.group !== gi || dropAt.tile !== tile) {
                    setDropAt({ group: gi, tile });
                  }
                }}
                onDragLeave={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
                  setDropAt((d) => (d?.group === gi ? null : d));
                }}
                onDrop={(e) => {
                  if (!dragId.current) return;
                  e.preventDefault();
                  const tile = tileUnder(e.target);
                  if (tile) dropOn(tile);
                  else dropInSection(gi);
                  endDrag();
                }}
              >
                {/* Wraps: on a phone the heading keeps a line to itself and
                    its buttons drop under it, to the right. Squeezed onto one
                    line the box showed the first word of its own heading, and
                    less while "กำลังอัปโหลด 3/12" was in the button. */}
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <div className="flex min-w-[min(100%,15rem)] flex-1 items-center gap-2">
                    <span className="text-sm font-semibold text-muted-foreground">
                      {gi + 1}.
                    </span>
                    <SectionHeading
                      name={g.name}
                      onRename={(to) => renameSection(g.name, to)}
                    />
                  </div>
                  {/* Move the whole heading, photos and all. Shown only when
                      there is more than one heading with photos to swap. */}
                  {groups.filter((x) => x.ids.length).length > 1 && g.ids.length ? (
                    <div className="flex">
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => moveSection(gi, gi - 1)}
                        disabled={gi === 0 || busy("photoOrder")}
                        aria-label="เลื่อนหัวข้อขึ้น"
                        title="เลื่อนหัวข้อขึ้น"
                        className="h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10"
                      >
                        <ChevronUp className="h-4 w-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => moveSection(gi, gi + 1)}
                        disabled={!groups[gi + 1]?.ids.length || busy("photoOrder")}
                        aria-label="เลื่อนหัวข้อลง"
                        title="เลื่อนหัวข้อลง"
                        className="h-8 w-8 pointer-coarse:h-10 pointer-coarse:w-10"
                      >
                        <ChevronDown className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : null}
                  {/* Not filled: there is one of these under every heading,
                      and the page's filled buttons are รับงาน and ปิดงาน. */}
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={uploading}
                    onClick={() => {
                      pendingSection.current = g.name;
                      fileRef.current?.click();
                    }}
                    className="text-primary"
                  >
                    {uploadingTo === g.name ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <ImagePlus className="h-4 w-4" />
                    )}
                    {uploadingTo === g.name ? uploadNote || "กำลังอัปโหลด…" : "เพิ่มรูป"}
                  </Button>
                  {g.ids.length === 0 && draftSections.includes(g.name) ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() =>
                        setDraftSections((d) => d.filter((n) => n !== g.name))
                      }
                      aria-label="ลบหัวข้อ"
                      title="ลบหัวข้อ"
                      // The height of the sm button beside it, on both pointers.
                      className="h-8 w-8 hover:text-destructive pointer-coarse:h-10 pointer-coarse:w-10"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  ) : null}
                </div>

                {g.ids.length === 0 ? (
                  <p className="rounded-md border border-dashed border-border px-3 py-4 text-center text-sm text-muted-foreground">
                    {photos.length === 0
                      ? "ยังไม่มีรูป — กด “เพิ่มรูป” เพื่ออัปโหลดภาพหน้างาน"
                      : "ลากรูปมาวางที่นี่ หรือกด “เพิ่มรูป” · บนมือถือใช้ปุ่ม ▶ ที่รูปสุดท้ายของหัวข้อก่อนหน้า"}
                  </p>
                ) : (
                  // Small tiles, as many to a row as fit: three on a phone,
                  // six or seven on a desktop, so the next heading is on
                  // screen to drag into. Not below 5.75rem — the ◀ ▶ pair
                  // along the bottom needs that much to fit side by side.
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(5.75rem,1fr))] gap-2">
                    {g.ids.map((id, idx) => {
                      const ph = byId.get(id);
                      if (!ph) return null;
                      // The ◀▶ buttons walk the whole page, crossing headings
                      // as they go, so they stop only at its two ends.
                      const atStart = gi === 0 && idx === 0;
                      const atEnd =
                        gi === groups.length - 1 && idx === g.ids.length - 1;
                      return (
                        <div
                          key={ph.id}
                          data-photo-id={ph.id}
                          draggable
                          onDragStart={(e) => {
                            dragId.current = ph.id;
                            e.dataTransfer.effectAllowed = "move";
                            // Firefox starts no drag without some data set.
                            e.dataTransfer.setData("text/plain", ph.id);
                            // The picture follows the pointer, not the
                            // picture with its caption box hanging under it.
                            const square = e.currentTarget.firstElementChild;
                            if (square instanceof HTMLElement) {
                              e.dataTransfer.setDragImage(
                                square,
                                square.offsetWidth / 2,
                                square.offsetHeight / 2
                              );
                            }
                            setDraggingId(ph.id);
                          }}
                          onDragEnd={endDrag}
                          className={cn(
                            "min-w-0 transition-opacity",
                            draggingId === ph.id && "opacity-40"
                          )}
                        >
                          <div
                            className={cn(
                              "group relative aspect-square cursor-move overflow-hidden rounded-md border border-border bg-muted",
                              // Where the dragged photo would land: here,
                              // and this one moves along one place.
                              dropAt?.tile === ph.id &&
                                draggingId !== ph.id &&
                                "ring-2 ring-primary ring-offset-2 ring-offset-card"
                            )}
                          >
                            {/* Not a <button>: Firefox will not start a drag
                                from inside one, and the whole tile is the
                                handle. */}
                            <div
                              role="button"
                              tabIndex={0}
                              onClick={() => setViewerId(ph.id)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  setViewerId(ph.id);
                                }
                              }}
                              className="absolute inset-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                              aria-label="เปิดดูรูป"
                            >
                              <UprightImg
                                src={ph.url}
                                maxEdge={480}
                                turns={turnsOf(ph)}
                                alt={ph.caption || "รูปหน้างาน"}
                                draggable={false}
                                className="absolute inset-0 h-full w-full object-cover"
                              />
                            </div>
                            {/* row-actions: shown on hover under a mouse and
                                always on a touch screen, a tablet included,
                                where there is no hover to show them. */}
                            <div
                              className={cn(
                                "row-actions absolute right-1 top-1 flex",
                                busy(`photo-${ph.id}`) && "md:opacity-100"
                              )}
                            >
                              <button
                                type="button"
                                onClick={() => rotatePhoto(ph)}
                                className={cn(TILE_BUTTON, "mr-1")}
                                aria-label="หมุนรูป"
                                title="หมุนรูป"
                              >
                                <RotateCw className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => removePhoto(ph)}
                                disabled={busy(`photo-${ph.id}`)}
                                className={TILE_BUTTON}
                                aria-label="ลบรูป"
                              >
                                {busy(`photo-${ph.id}`) ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <Trash2 className="h-4 w-4" />
                                )}
                              </button>
                            </div>
                            {/* Dragging is a mouse; these are for the phone the
                                photographs were taken on. The strip itself lets
                                a tap through, so the gap between the two arrows
                                still opens the photo. */}
                            <div className="row-actions pointer-events-none absolute inset-x-1 bottom-1 flex justify-between">
                              <button
                                type="button"
                                onClick={() => nudge(ph.id, -1)}
                                disabled={atStart || busy("photoOrder")}
                                aria-label="ย้ายไปก่อนหน้า"
                                className={cn(TILE_BUTTON, "pointer-events-auto disabled:opacity-30")}
                              >
                                <ChevronLeft className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => nudge(ph.id, 1)}
                                disabled={atEnd || busy("photoOrder")}
                                aria-label="ย้ายไปถัดไป"
                                className={cn(TILE_BUTTON, "pointer-events-auto disabled:opacity-30")}
                              >
                                <ChevronRight className="h-4 w-4" />
                              </button>
                            </div>
                          </div>
                          <PhotoCaption
                            photo={ph}
                            workOrderId={workOrder.id}
                            onSaved={() => router.refresh()}
                          />
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            ))}
          </CardContent>
        </Card>

        {/* Customer sign-off. Captured on site from งานของฉัน, and here too —
            a technician finishing a job is as likely to be on this page. */}
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3">
            <CardTitle>ลายเซ็นลูกค้า</CardTitle>
            <Button variant="secondary" size="sm" onClick={() => setSigning(true)}>
              <PenLine className="h-4 w-4" /> {signatureUrl ? "เซ็นใหม่" : "ขอลายเซ็น"}
            </Button>
          </CardHeader>
          <CardContent>
            {signatureUrl ? (
              <div className="flex flex-wrap items-center gap-4">
                <Image
                  src={signatureUrl}
                  alt="ลายเซ็นลูกค้า"
                  width={320}
                  height={120}
                  unoptimized
                  className="h-24 w-auto max-w-full rounded-md border border-border bg-white object-contain"
                />
                <div className="min-w-0 text-sm">
                  <div className="break-words font-medium">{workOrder.signed_by || "—"}</div>
                  {workOrder.signed_at ? (
                    <div className="whitespace-nowrap text-muted-foreground">
                      {fmtDateTime(workOrder.signed_at)}
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <p className="py-6 text-center text-sm text-muted-foreground">
                ยังไม่ได้เซ็นรับงาน — กด “ขอลายเซ็น” แล้วส่งเครื่องให้ลูกค้าเซ็น
              </p>
            )}
          </CardContent>
        </Card>
      </div>
      )}

      {/* The last thing that happens on the job, at the end of the page it
          happens on. Same rule as งานของฉัน: unsigned, it leads to the pad
          rather than refusing, because that is the step it is waiting on. */}
      {workOrder.status === "review" ? (
        canApprove ? (
          <button
            type="button"
            disabled={busy("status")}
            onClick={() => changeStatus("completed")}
            className={cn(
              "mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-700 py-4 text-base font-semibold text-white shadow-sm transition-colors hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-50 sm:mt-6",
              FOCUS_RING
            )}
          >
            {busy("status") ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <CheckCircle2 className="h-5 w-5" />
            )}
            {busy("status") ? "กำลังบันทึก…" : "ตรวจแล้ว เปลี่ยนเป็นเสร็จสิ้น"}
          </button>
        ) : (
          <p className="mt-4 rounded-lg border border-border bg-muted/50 px-4 py-3 text-center text-sm text-muted-foreground sm:mt-6">
            ปิดงานแล้ว รอแอดมินหรือผู้จ่ายงานตรวจสอบ
          </p>
        )
      ) : viewOnly || workOrder.status === "completed" || workOrder.status === "cancelled" ? null : (
        <button
          type="button"
          disabled={busy("status")}
          onClick={() =>
            !workOrder.signature_path
              ? setSigning(true)
              : workOrder.started_at
                ? changeStatus(canApprove ? "completed" : "review")
                : document.getElementById("started_at")?.focus()
          }
          className={cn(
            "mt-4 flex w-full items-center justify-center gap-2 rounded-lg py-4 text-base font-semibold text-white shadow-sm transition-colors disabled:opacity-50 sm:mt-6",
            FOCUS_RING,
            // A step deeper than emerald-600: white on that is 3.8:1, short
            // of what a label needs to be read outdoors.
            workOrder.signature_path && workOrder.started_at
              ? "bg-emerald-700 hover:bg-emerald-800 active:bg-emerald-900"
              : "bg-slate-500 hover:bg-slate-600 active:bg-slate-700"
          )}
        >
          {busy("status") ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : !workOrder.signature_path ? (
            <PenLine className="h-5 w-5" />
          ) : workOrder.started_at ? (
            <CheckCircle2 className="h-5 w-5" />
          ) : (
            <CalendarClock className="h-5 w-5" />
          )}
          {busy("status")
            ? "กำลังบันทึก…"
            : !workOrder.signature_path
              ? "ขอลายเซ็นก่อนปิดงาน"
              : workOrder.started_at
                ? "ปิดงาน"
                : "กรอกเวลาเริ่มงานก่อนปิดงาน"}
        </button>
      )}

      <SignaturePad
        open={signing}
        onClose={() => setSigning(false)}
        onSave={saveSignature}
        subtitle={[woCode(workOrder), workOrder.title].filter(Boolean).join(" · ")}
        defaultName={contactName ?? ""}
      />

      <PhotoViewer
        photos={shownPhotos.map((p) => ({ ...p, rotation: turnsOf(p) }))}
        index={(() => {
          if (viewerId === null) return null;
          const i = shownPhotos.findIndex((p) => p.id === viewerId);
          return i === -1 ? null : i;
        })()}
        onClose={() => setViewerId(null)}
        onIndexChange={(i) => setViewerId(shownPhotos[i]?.id ?? null)}
        onRotate={
          viewOnly
            ? undefined
            : (i) => {
                const ph = shownPhotos[i];
                if (ph) rotatePhoto(ph);
              }
        }
      />

      {editing ? (
        <WorkOrderModal
          open={editing}
          onClose={() => setEditing(false)}
          editing={workOrder}
          technicians={technicians}
          assetIds={assetIds}
          onSaved={() => {
            setEditing(false);
            router.refresh();
          }}
        />
      ) : null}
      {suggesting ? (
        <SuggestModal
          job={{
            id: workOrder.id,
            code: woCode(workOrder),
            type: typeLabel(workOrder.type),
            technicianId: workOrder.technician_id,
            technicianName,
          }}
          onClose={() => setSuggesting(false)}
          onAssigned={() => {
            setSuggesting(false);
            router.refresh();
          }}
        />
      ) : null}
      {changeLog ? <div className="mt-6">{changeLog}</div> : null}
    </div>
  );
}

/**
 * "บันทึกไฟล์รูปหน้างาน" — the site photos as their own document, one heading
 * to a file.
 *
 * A browser saves one PDF per print, so one file per heading means one print
 * per heading, which means asking which. With a single heading there is
 * nothing to ask and the button just goes.
 */
function PhotoFileButton({
  workOrderId,
  groups,
}: {
  workOrderId: string;
  groups: { name: string; ids: string[] }[];
}) {
  // Where the list of headings hangs, measured as it opens (null = closed).
  // The button wraps to a different place on every screen width, so a list
  // pinned to one of its edges ran off the side of a phone; it is slid back
  // inside the page instead.
  const [place, setPlace] = useState<{ left: number; width: number } | null>(null);
  const anchor = useRef<HTMLDivElement>(null);
  if (groups.length === 0) return null;

  const href = (name: string) =>
    `/work-orders/${workOrderId}/photos?section=${encodeURIComponent(name)}&print=1`;
  const label = (name: string) => name || "รูปหน้างาน (ไม่มีหัวข้อ)";

  if (groups.length === 1) {
    return (
      <Link href={href(groups[0].name)} className={LINK_BUTTON}>
        <LinkPending>
          <Images className="h-4 w-4" />
        </LinkPending>
        บันทึกไฟล์รูปหน้างาน
      </Link>
    );
  }

  const close = () => setPlace(null);
  function toggle() {
    if (place || !anchor.current) return close();
    setPlace(clampPopover(anchor.current, (room) => Math.min(288, room), "right"));
  }

  return (
    <div
      ref={anchor}
      className="relative"
      onKeyDown={(e) => {
        if (e.key === "Escape") close();
      }}
    >
      <button
        type="button"
        onClick={toggle}
        aria-haspopup="true"
        aria-expanded={place !== null}
        className={LINK_BUTTON}
      >
        <Images className="h-4 w-4" /> บันทึกไฟล์รูปหน้างาน
      </button>
      {place ? (
        <>
          {/* Anywhere else closes it. */}
          <button
            type="button"
            aria-label="ปิดเมนู"
            tabIndex={-1}
            onClick={close}
            className="fixed inset-0 z-30 cursor-default"
          />
          <div
            style={{ left: place.left, width: place.width }}
            className="absolute z-40 mt-1 rounded-md border border-border bg-card p-1 shadow-lg"
          >
            <div className="px-2 py-1.5 text-xs text-muted-foreground">
              เลือกหัวข้อ — ได้ 1 ไฟล์ต่อ 1 หัวข้อ
            </div>
            {groups.map((g) => (
              <Link
                key={g.name || "--untitled"}
                href={href(g.name)}
                onClick={close}
                className="flex min-h-(--control-h) items-center justify-between gap-3 rounded-md px-2 py-2 text-sm hover:bg-muted active:bg-border/70 focus-visible:bg-muted focus-visible:outline-none"
              >
                <span className="min-w-0 truncate">{label(g.name)}</span>
                <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground">
                  {g.ids.length} รูป
                </span>
              </Link>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

/**
 * The heading a run of photos prints under — "รูปก่อนทำงาน", then
 * "รูปหลังทำงาน". Saved when the box is left, like the captions below it, and
 * offering the usual four so most headings are a tap rather than a sentence
 * typed with one thumb.
 *
 * Emptying it is how a heading is removed: its photos fall back into the
 * untitled run rather than disappearing with the word.
 */
function SectionHeading({
  name,
  onRename,
}: {
  name: string;
  onRename: (to: string) => void;
}) {
  const [text, setText] = useState(name);
  const [known, setKnown] = useState(name);
  if (known !== name) {
    setKnown(name);
    setText(name);
  }
  const listId = useId();

  return (
    <>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => onRename(text)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setText(name);
        }}
        list={listId}
        placeholder="หัวข้อรูป เช่น Picture before Work"
        aria-label="หัวข้อรูป"
        // The height of the sm button beside it. On touch that is also what
        // the 16px text a field gets there needs.
        className={cn(
          "h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm font-medium placeholder:font-normal placeholder:text-muted-foreground pointer-coarse:h-10",
          FIELD_FOCUS
        )}
      />
      <datalist id={listId}>
        {SECTION_IDEAS.map((n) => (
          <option key={n} value={n} />
        ))}
      </datalist>
    </>
  );
}

/**
 * The caption under one photo, saved when the box is left.
 *
 * A photograph of a corroded fitting says nothing on its own a year later, and
 * the report prints these under each picture — so this is the difference
 * between evidence and a page of pipes. Saved on blur rather than behind a
 * button: on site the next thing anyone does is tap the following photo.
 */
function PhotoCaption({
  photo,
  workOrderId,
  onSaved,
}: {
  photo: PhotoWithUrl;
  workOrderId: string;
  onSaved: () => void;
}) {
  const saved = photo.caption ?? "";
  const [text, setText] = useState(saved);
  const [saving, setSaving] = useState(false);
  const [, startTransition] = useTransition();

  function commit() {
    if (text.trim() === saved.trim() || saving) return;
    setSaving(true);
    startTransition(async () => {
      const res = await saveWorkOrderPhotoCaption(photo.id, text, workOrderId);
      setSaving(false);
      if (!res.ok) {
        setText(saved);
        return alert(res.error);
      }
      onSaved();
    });
  }

  return (
    <input
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
        if (e.key === "Escape") setText(saved);
      }}
      disabled={saving}
      placeholder="คำบรรยาย…"
      aria-label="คำบรรยายรูป"
      // Taller on touch: a field's text is 16px there, and the box is tapped
      // with a thumb between two photos.
      className={cn(
        "mt-1 h-7 w-full min-w-0 rounded-md border border-input bg-background px-2 text-xs placeholder:text-muted-foreground disabled:opacity-50 pointer-coarse:h-10",
        FIELD_FOCUS
      )}
    />
  );
}

function Info({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  /** A node, not a string: the contact row carries a button under the name. */
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-start gap-2">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
      {/* min-w-0 + break-words: a serial number has no spaces to wrap at, and
          one of them in a grid cell widens the whole phone screen. */}
      <div className="min-w-0 break-words">
        <div className="text-xs text-muted-foreground">{label}</div>
        <div className="text-sm">{value}</div>
      </div>
    </div>
  );
}

/**
 * One card for a list of consumable lines — วัสดุที่ใช้ or ของที่เบิกจาก store.
 * Both record the same thing (name, qty, unit, unit price, optional asset) and
 * both want a cost total, so they share this component and differ only by the
 * `source` written to work_order_parts.
 */
function PartsCard({
  title,
  emptyText,
  source,
  namePlaceholder = "ชื่อรายการ เช่น มอเตอร์, สายพาน…",
  qtyPlaceholder = "จำนวน",
  unitPlaceholder = "หน่วย เช่น ชิ้น",
  pricePlaceholder = "ราคาต่อหน่วย (บาท)",
  perUnit = "หน่วย",
  parts,
  catalog = [],
  linkedAssets,
  workOrderId,
  onChanged,
}: {
  title: string;
  emptyText: string;
  source: "material" | "store" | "labor";
  /** Wording only — labour is counted in hours, materials in pieces. */
  namePlaceholder?: string;
  qtyPlaceholder?: string;
  unitPlaceholder?: string;
  pricePlaceholder?: string;
  perUnit?: string;
  parts: PartRow[];
  /** คลังอะไหล่ popped up under the name box — only the store card gets it. */
  catalog?: CatalogItem[];
  /** Only the assets on this job — the picker and labels never need more. */
  linkedAssets: AssetOption[];
  workOrderId: string;
  onChanged: () => void;
}) {
  const { run, busy } = useBusyTransition();
  const EMPTY = {
    name: "",
    qty: "1",
    unit: "",
    unit_price: "",
    equipment_id: "",
    product_id: "",
  };
  const [draft, setDraft] = useState(EMPTY);

  /** Picking an item fills the line; it can still be edited before เพิ่ม. */
  function pick(item: CatalogItem) {
    setDraft({
      ...draft,
      product_id: item.id,
      name: item.sku ? `${item.name} (${item.sku})` : item.name,
      unit: item.unit ?? draft.unit,
      unit_price: item.price != null ? String(Number(item.price)) : "",
    });
  }

  // Derived, never stored: a stored total would drift from the lines.
  const total = parts.reduce(
    (sum, p) => sum + (p.unit_price != null ? Number(p.qty) * Number(p.unit_price) : 0),
    0
  );
  const priceless = parts.filter((p) => p.unit_price == null).length;

  function add(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.name.trim()) return;
    run("add", async () => {
      const res = await addWorkOrderPart(
        workOrderId,
        draft.name,
        Number(draft.qty) || 1,
        draft.equipment_id || null,
        draft.unit || null,
        draft.unit_price === "" ? null : Number(draft.unit_price),
        source,
        draft.product_id || null
      );
      if (!res.ok) return alert(res.error);
      setDraft(EMPTY);
      onChanged();
    });
  }

  function remove(part: PartRow) {
    if (!confirm(`ลบ “${part.name}” ออกจากรายการ?`)) return;
    run(`part-${part.id}`, async () => {
      const res = await deleteWorkOrderPart(part.id, workOrderId);
      if (!res.ok) alert(res.error);
      else onChanged();
    });
  }

  // The add form is three rows, open or not. An empty card on a phone keeps it
  // folded behind "เพิ่มรายการ": three empty cards of open form stood between
  // the diagnosis and the notes, photos and signature a technician is reaching
  // for. Once the card has a line, or from sm up, it is simply there. Decided
  // in CSS, so the server and the phone draw the same thing.
  const [adding, setAdding] = useState(false);
  const formOpen = adding || parts.length > 0;

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-3">
        <CardTitle>
          {title}{" "}
          <span className="text-sm font-normal text-muted-foreground">({parts.length})</span>
        </CardTitle>
        {formOpen ? null : (
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setAdding(true)}
            className="sm:hidden"
          >
            <Plus className="h-4 w-4" /> เพิ่มรายการ
          </Button>
        )}
      </CardHeader>
      <CardContent>
        <div className="space-y-1">
          {parts.map((part) => {
            const asset = linkedAssets.find((a) => a.id === part.equipment_id);
            return (
              <div
                key={part.id}
                className="group flex items-center gap-2 rounded-md px-1 py-1.5 hover:bg-muted/40"
              >
                {/* min-w-0 + break-words: a part number has no spaces to wrap
                    at, and one of them pushed the price and the delete
                    button off the side of the card. */}
                <span className="min-w-0 flex-1 break-words text-sm">
                  {part.name}{" "}
                  <span className="text-muted-foreground">
                    ×{Number(part.qty)}
                    {part.unit ? ` ${part.unit}` : ""}
                    {part.unit_price != null
                      ? ` · ${formatCurrency(Number(part.unit_price))}/${perUnit}`
                      : ""}
                  </span>
                  {asset ? (
                    <span className="block text-xs text-muted-foreground">{asset.name}</span>
                  ) : null}
                </span>
                {part.unit_price != null ? (
                  <span className="whitespace-nowrap text-sm font-medium">
                    {formatCurrency(Number(part.qty) * Number(part.unit_price))}
                  </span>
                ) : null}
                <div
                  className={cn(
                    "row-actions -my-1 -mr-1 shrink-0",
                    busy(`part-${part.id}`) && "md:opacity-100"
                  )}
                >
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => remove(part)}
                    disabled={busy(`part-${part.id}`)}
                    aria-label={`ลบ ${part.name}`}
                    title="ลบ"
                    // 32px in a mouse's compact row; the full 44px on touch.
                    className="h-8 w-8 pointer-coarse:h-11 pointer-coarse:w-11"
                  >
                    {busy(`part-${part.id}`) ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Trash2 className="h-4 w-4 text-destructive" />
                    )}
                  </Button>
                </div>
              </div>
            );
          })}
          {parts.length === 0 ? (
            <p className="py-2 text-sm text-muted-foreground">{emptyText}</p>
          ) : null}
        </div>

        {parts.length > 0 ? (
          <div className="mt-2 flex items-center justify-between gap-3 border-t border-border pt-2">
            <span className="text-sm font-medium">รวม</span>
            <div className="min-w-0 text-right">
              <div className="whitespace-nowrap text-base font-bold">{formatCurrency(total)}</div>
              {priceless > 0 ? (
                <div className="text-xs text-muted-foreground">
                  ยังไม่ได้ระบุราคา {priceless} รายการ
                </div>
              ) : null}
            </div>
          </div>
        ) : null}

        <form
          onSubmit={add}
          className={cn("mt-3 space-y-2", formOpen ? null : "hidden sm:block")}
        >
          <div className="flex gap-2">
            <PartNameField
              value={draft.name}
              // Typing over a picked item makes it a typed-in line again.
              onType={(name) => setDraft({ ...draft, name, product_id: "" })}
              onPick={pick}
              catalog={catalog}
              placeholder={
                catalog.length > 0 ? "พิมพ์หรือเลือกจากคลังอะไหล่ (ชื่อ / Part No.)" : namePlaceholder
              }
            />
            <Input
              type="number"
              inputMode="numeric"
              min="1"
              step="1"
              value={draft.qty}
              onChange={(e) => setDraft({ ...draft, qty: e.target.value })}
              className="w-20 shrink-0"
              aria-label="จำนวน"
              placeholder={qtyPlaceholder}
            />
          </div>
          <div className="flex gap-2">
            <Input
              value={draft.unit}
              onChange={(e) => setDraft({ ...draft, unit: e.target.value })}
              className="w-28 shrink-0"
              aria-label="หน่วย"
              placeholder={unitPlaceholder}
            />
            <Input
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              value={draft.unit_price}
              onChange={(e) => setDraft({ ...draft, unit_price: e.target.value })}
              aria-label="ราคาต่อหน่วย"
              placeholder={pricePlaceholder}
            />
          </div>
          <div className="flex gap-2">
            <Select
              value={draft.equipment_id}
              onChange={(e) => setDraft({ ...draft, equipment_id: e.target.value })}
              aria-label="Asset ที่เกี่ยวข้อง"
            >
              <option value="">— ไม่ระบุ Asset —</option>
              {linkedAssets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </Select>
            {/* Not filled: there are three of these cards, and the page's
                filled buttons are รับงาน and ปิดงาน. */}
            <Button
              type="submit"
              variant="secondary"
              disabled={busy("add")}
              className="shrink-0 text-primary"
            >
              {busy("add") ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Plus className="h-4 w-4" />
              )}
              เพิ่ม
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** How many catalogue rows the pop-up draws; typing more narrows the rest. */
const PART_SUGGESTIONS = 50;

/**
 * The part-name box, with the คลังอะไหล่ catalogue popping up under it on focus
 * and narrowing as the technician types (name, part number or group). Picking
 * a row fills the line; anything not in the catalogue is still typed freely.
 */
function PartNameField({
  value,
  onType,
  onPick,
  catalog,
  placeholder,
}: {
  value: string;
  onType: (name: string) => void;
  onPick: (item: CatalogItem) => void;
  catalog: CatalogItem[];
  placeholder: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [box, setBox] = useState<{ left: number; width: number } | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const matches = useMemo(() => {
    const words = value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hits = words.length
      ? catalog.filter((p) => {
          const text = `${p.name} ${p.sku ?? ""} ${p.category ?? ""}`.toLowerCase();
          return words.every((w) => text.includes(w));
        })
      : catalog;
    return hits;
  }, [catalog, value]);
  const shown = matches.slice(0, PART_SUGGESTIONS);
  const visible = open && catalog.length > 0;

  function show() {
    // At least 20rem wide, so a long part name is readable on a phone too.
    if (rootRef.current) {
      setBox(clampPopover(rootRef.current, (avail, own) => Math.max(own, Math.min(320, avail))));
    }
    setOpen(true);
  }

  function choose(item: CatalogItem) {
    onPick(item);
    setOpen(false);
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (!visible) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        show();
      }
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && shown[active]) {
      // Choose the row rather than submit the half-typed name.
      e.preventDefault();
      choose(shown[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <Input
        value={value}
        onChange={(e) => {
          onType(e.target.value);
          setActive(0);
          if (!open) show();
        }}
        onFocus={show}
        onClick={() => !open && show()}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        aria-label="ชื่อรายการ"
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={visible}
        aria-controls={listId}
      />
      {visible ? (
        <div
          className="absolute top-full z-50 mt-1 overflow-hidden rounded-md border border-border bg-card text-foreground shadow-lg"
          style={box ? { left: box.left, width: box.width } : { left: 0, right: 0 }}
        >
          <div className="border-b border-border px-3 py-1.5 text-xs text-muted-foreground">
            คลังอะไหล่ · {matches.length} รายการ
          </div>
          <ul id={listId} role="listbox" className="max-h-72 overflow-y-auto py-1">
            {shown.map((p, i) => (
              <li
                key={p.id}
                role="option"
                aria-selected={i === active}
                // mousedown, not click: the input's blur would close the list first.
                onMouseDown={(e) => {
                  e.preventDefault();
                  choose(p);
                }}
                onMouseEnter={() => setActive(i)}
                className={cn(
                  "cursor-pointer px-3 py-2 text-sm",
                  i === active && "bg-muted"
                )}
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 break-words">{p.name}</span>
                  {p.price != null ? (
                    <span className="shrink-0 whitespace-nowrap font-medium">
                      {formatCurrency(Number(p.price))}
                    </span>
                  ) : null}
                </div>
                <div className="text-xs text-muted-foreground">
                  {[p.sku, p.category].filter(Boolean).join(" · ")}
                </div>
              </li>
            ))}
            {shown.length === 0 ? (
              <li className="px-3 py-2 text-sm text-muted-foreground">
                ไม่พบในคลัง — กด เพิ่ม เพื่อใช้ชื่อที่พิมพ์
              </li>
            ) : null}
          </ul>
          {matches.length > shown.length ? (
            <div className="border-t border-border px-3 py-1.5 text-xs text-muted-foreground">
              แสดง {shown.length} จาก {matches.length} — พิมพ์เพิ่มเพื่อค้นหา
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
