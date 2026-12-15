"use client";

import { useMemo, useOptimistic, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  closestCorners,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  Lock,
  Pencil,
  Plus,
  Trash2,
  User,
} from "lucide-react";
import type { Deal, Stage } from "@/lib/database.types";
import { PageHeader } from "@/components/app/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { Combobox } from "@/components/ui/combobox";
import { Textarea } from "@/components/ui/textarea";
import { Modal, ModalFooter } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/empty-state";
import { cn, formatCurrency } from "@/lib/utils";
import { DEPARTMENTS } from "@/lib/departments";
import { saveDeal, deleteDeal, updateDealStage } from "./actions";
import { createStage, renameStage, deleteStage, moveStage } from "./stage-actions";

type Option = { id: string; name: string };

/*
 * A column's heading is two lines: its name and count, then its total and —
 * for an admin — the stage's buttons. Both lines hold one height in every
 * column of the board, the ones whose stage cannot be edited included, so the
 * drop zones all start level.
 */
/** As tall as the rename field, so a column does not shift while it is renamed. */
const HEADING_LINE = "flex min-h-7 min-w-0 items-center gap-2 pointer-coarse:min-h-9";
const SUBLINE = "flex items-center justify-between gap-2";
/** Tall enough for the stage buttons: 28px for a mouse, 44px under a thumb. */
const SUBLINE_MANAGED = cn(SUBLINE, "min-h-7 pointer-coarse:min-h-11");

/** A small icon button on the board: 28px for a mouse, 44px under a thumb. */
const ICON_BUTTON =
  "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-30 pointer-coarse:h-11 pointer-coarse:w-11";

export function DealsBoard({
  stages,
  deals: initialDeals,
  companies,
  contacts,
  canManageStages = false,
}: {
  stages: Stage[];
  deals: Deal[];
  companies: Option[];
  contacts: Option[];
  /** Admins can add / rename / reorder / delete this board's stages. */
  canManageStages?: boolean;
}) {
  const router = useRouter();

  // Everyone who can open the deals page sees every board.
  const boards = DEPARTMENTS;

  // Optimistic board: a dragged card lands under the finger immediately and
  // React reverts to the server list by itself if the move fails — no
  // hand-rolled mirror state, no stale-snapshot rollback races.
  const [deals, moveDealOptimistic] = useOptimistic(
    initialDeals,
    (ds, move: { id: string; stageId: string }) =>
      ds.map((d) => (d.id === move.id ? { ...d, stage_id: move.stageId } : d))
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [activeDept, setActiveDept] = useState<string>(boards[0].value);
  const [, startTransition] = useTransition();

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } })
  );

  const companyName = useMemo(() => {
    const m = new Map(companies.map((c) => [c.id, c.name]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [companies]);
  const contactName = useMemo(() => {
    const m = new Map(contacts.map((c) => [c.id, c.name]));
    return (id: string | null) => (id ? m.get(id) : undefined);
  }, [contacts]);

  // Stages grouped per board, each ordered: open stages (by position), then
  // Won, then lost stages (Missed / Cancelled / …) pinned to the end.
  const stagesByBoard = useMemo(() => {
    const m = new Map<string, Stage[]>();
    for (const s of stages) {
      const arr = m.get(s.board_key) ?? [];
      arr.push(s);
      m.set(s.board_key, arr);
    }
    for (const [k, list] of m) {
      const open = list.filter((s) => !s.is_won && !s.is_lost);
      const won = list.filter((s) => s.is_won);
      const lost = list.filter((s) => s.is_lost);
      const byPos = (a: Stage, b: Stage) => a.position - b.position;
      m.set(k, [...open.sort(byPos), ...won.sort(byPos), ...lost.sort(byPos)]);
    }
    return m;
  }, [stages]);
  const boardStages = useMemo(
    () => stagesByBoard.get(activeDept) ?? [],
    [stagesByBoard, activeDept]
  );
  const firstStageOf = (board: string) => {
    const list = stagesByBoard.get(board) ?? [];
    return (list.find((s) => !s.is_won && !s.is_lost) ?? list[0])?.id ?? "";
  };

  const visibleDeals = useMemo(
    () => deals.filter((d) => (d.department || "unigreen") === activeDept),
    [deals, activeDept]
  );

  const byStage = useMemo(() => {
    const map = new Map<string, Deal[]>();
    boardStages.forEach((s) => map.set(s.id, []));
    // A deal whose stage isn't on this board (stray data) would be counted on
    // the tab yet render in no column — park it in the first open column so it
    // stays findable; editing or dragging it re-files it properly.
    const fallback = boardStages.find((s) => !s.is_won && !s.is_lost) ?? boardStages[0];
    visibleDeals.forEach((d) => {
      const col = map.get(d.stage_id) ?? (fallback && map.get(fallback.id));
      col?.push(d);
    });
    return map;
  }, [visibleDeals, boardStages]);

  // ---- Modal state ----
  const firstStage = firstStageOf(activeDept);
  const EMPTY = {
    title: "",
    value: "",
    currency: "THB",
    stage_id: firstStage,
    department: "unigreen",
    company_id: "",
    contact_id: "",
    expected_close_date: "",
    notes: "",
  };
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Deal | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  function openCreate(stageId?: string) {
    const sid = stageId || firstStage;
    if (!sid) {
      // A board with no stages has no column to file the deal under — and an
      // empty stage <Select> would leave the form unsubmittable with no clue.
      alert("บอร์ดนี้ยังไม่มีขั้นตอน — เพิ่มขั้นตอนของบอร์ดก่อนจึงจะเพิ่มดีลได้");
      return;
    }
    setEditing(null);
    setForm({ ...EMPTY, stage_id: sid, department: activeDept });
    setError(null);
    setOpen(true);
  }
  function openEdit(d: Deal) {
    const dept = d.department || "unigreen";
    // A stray stage from another board would re-file the deal there on save.
    const onBoard = (stagesByBoard.get(dept) ?? []).some((s) => s.id === d.stage_id);
    setEditing(d);
    setForm({
      title: d.title,
      value: d.value != null ? String(d.value) : "",
      currency: d.currency || "THB",
      stage_id: onBoard ? d.stage_id : firstStageOf(dept),
      department: dept,
      company_id: d.company_id || "",
      contact_id: d.contact_id || "",
      expected_close_date: d.expected_close_date || "",
      notes: d.notes || "",
    });
    setError(null);
    setOpen(true);
  }
  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);
    startTransition(async () => {
      const res = await saveDeal({
        id: editing?.id,
        ...form,
        company_id: form.company_id || null,
        contact_id: form.contact_id || null,
        expected_close_date: form.expected_close_date || null,
      });
      setSaving(false);
      if (!res.ok) return setError(res.error);
      setOpen(false);
      router.refresh();
    });
  }
  function remove(d: Deal) {
    if (!confirm(`ลบดีล "${d.title}"?`)) return;
    startTransition(async () => {
      const res = await deleteDeal(d.id);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }

  // ---- Stage management (admin only) ----
  const [stageBusy, setStageBusy] = useState(false);
  function runStage(fn: () => Promise<{ ok: boolean; error?: string }>) {
    setStageBusy(true);
    startTransition(async () => {
      const res = await fn();
      setStageBusy(false);
      if (!res.ok) alert(res.error);
      else router.refresh();
    });
  }
  // Open (reorderable) stages of the current board, to know the move edges.
  const openStageIds = boardStages
    .filter((s) => !s.is_won && !s.is_lost)
    .map((s) => s.id);

  // ---- Drag handlers ----
  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
  }
  function onDragEnd(e: DragEndEvent) {
    setActiveId(null);
    const { active, over } = e;
    if (!over) return;
    const dealId = String(active.id);
    const targetStage = String(over.id);
    const deal = deals.find((d) => d.id === dealId);
    if (!deal || deal.stage_id === targetStage) return;

    startTransition(async () => {
      moveDealOptimistic({ id: dealId, stageId: targetStage });
      const res = await updateDealStage(dealId, targetStage);
      if (!res.ok) alert(res.error); // useOptimistic reverts by itself
      else router.refresh();
    });
  }

  const activeDeal = activeId ? deals.find((d) => d.id === activeId) : null;
  const totalValue = visibleDeals.reduce((s, d) => s + (d.value || 0), 0);
  // One pass over the deals, not one per tab per render.
  const deptCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const d of deals) {
      const k = d.department || "unigreen";
      m.set(k, (m.get(k) ?? 0) + 1);
    }
    return m;
  }, [deals]);
  const deptCount = (v: string) => deptCounts.get(v) ?? 0;

  if (stages.length === 0) {
    return (
      <div>
        <PageHeader title="ดีล" />
        <EmptyState
          title="ยังไม่มีขั้นตอนไปป์ไลน์"
          description="รัน migration ฐานข้อมูลเพื่อสร้างขั้นตอนเริ่มต้นของไปป์ไลน์"
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="ไปป์ไลน์"
        subtitle={`${visibleDeals.length} ดีลในบอร์ดนี้ · รวม ${formatCurrency(totalValue)}`}
      >
        <Button onClick={() => openCreate()}>
          <Plus className="h-4 w-4" /> เพิ่มดีล
        </Button>
      </PageHeader>

      {/* Department boards. overflow-y-hidden: a sideways scroller scrolls
          down as well unless told not to, and the tabs' -mb-px gave it one
          pixel to scroll — enough for a swipe that starts on a tab to move the
          strip instead of the page. */}
      {boards.length > 1 ? (
      <div
        role="group"
        aria-label="บอร์ด"
        className="mb-4 flex gap-1 overflow-x-auto overflow-y-hidden overscroll-x-contain border-b border-border"
      >
        {boards.map((d) => (
          <button
            key={d.value}
            type="button"
            aria-pressed={activeDept === d.value}
            onClick={() => setActiveDept(d.value)}
            className={cn(
              // The ring is drawn inside: the strip clips what spills out.
              "relative -mb-px inline-flex shrink-0 items-center whitespace-nowrap rounded-t-md border-b-2 px-4 py-2 text-sm font-medium transition-colors pointer-coarse:min-h-11",
              "active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
              activeDept === d.value
                ? "border-primary text-primary"
                : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
          >
            {d.label}
            <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
              {deptCount(d.value)}
            </span>
          </button>
        ))}
      </div>
      ) : null}

      <DndContext
        sensors={sensors}
        collisionDetection={closestCorners}
        onDragStart={onDragStart}
        onDragEnd={onDragEnd}
      >
        <div
          className={cn(
            // overscroll-x-contain: a swipe that reaches the last column stops
            // there instead of becoming the browser's "back".
            "flex gap-4 overflow-x-auto overscroll-x-contain pb-4",
            // Under a thumb a swipe settles on a column instead of between
            // two. Not while a card is being dragged: the board scrolls by
            // itself at its edges then, and snapping pulls it straight back.
            !activeId && "pointer-coarse:snap-x pointer-coarse:snap-mandatory",
            // With a mouse the board is as tall as the window and each column
            // scrolls by itself, so the sideways scrollbar and the column
            // headings stay on screen however long a column gets. Touch keeps
            // the page scroll: a thumb moves a whole page more easily than a
            // 288px column.
            "lg:pointer-fine:h-[calc(100dvh-13rem)] lg:pointer-fine:min-h-[28rem]"
          )}
        >
          {boardStages.map((stage) => {
            const openIdx = openStageIds.indexOf(stage.id);
            return (
              <Column
                key={stage.id}
                stage={stage}
                deals={byStage.get(stage.id) ?? []}
                companyName={companyName}
                contactName={contactName}
                onAdd={() => openCreate(stage.id)}
                onEdit={openEdit}
                onDelete={remove}
                canManageStages={canManageStages}
                stageBusy={stageBusy}
                canMoveLeft={openIdx > 0}
                canMoveRight={openIdx >= 0 && openIdx < openStageIds.length - 1}
                onRenameStage={(name) => runStage(() => renameStage(stage.id, name))}
                onDeleteStage={() =>
                  confirm(`ลบขั้นตอน "${stage.name}"?`) &&
                  runStage(() => deleteStage(stage.id))
                }
                onMoveStage={(dir) => runStage(() => moveStage(stage.id, dir))}
              />
            );
          })}

          {canManageStages ? (
            <AddStageBox
              busy={stageBusy}
              onAdd={(name, clear) =>
                runStage(async () => {
                  const r = await createStage(activeDept, name);
                  if (r.ok) clear();
                  return r;
                })
              }
            />
          ) : null}
        </div>

        <DragOverlay>
          {activeDeal ? (
            <DealCardInner
              deal={activeDeal}
              companyName={companyName(activeDeal.company_id)}
              contactName={contactName(activeDeal.contact_id)}
              dragging
            />
          ) : null}
        </DragOverlay>
      </DndContext>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "แก้ไขดีล" : "เพิ่มดีล"}
        size="lg"
      >
        <form onSubmit={submit} className="space-y-4">
          <div>
            <Label htmlFor="title">ชื่อดีล *</Label>
            <Input
              id="title"
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              required
              autoFocus
            />
          </div>
          {/* Three across leaves a phone's stage picker room for four letters,
              so there the stage takes a line of its own. */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div>
              <Label htmlFor="value">มูลค่า</Label>
              <Input
                id="value"
                type="number"
                inputMode="decimal"
                min="0"
                value={form.value}
                onChange={(e) => setForm({ ...form, value: e.target.value })}
              />
            </div>
            <div>
              <Label htmlFor="currency">สกุลเงิน</Label>
              <Input
                id="currency"
                value={form.currency}
                onChange={(e) =>
                  setForm({ ...form, currency: e.target.value.toUpperCase() })
                }
                maxLength={3}
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <Label htmlFor="stage_id">ขั้นตอน</Label>
              <Select
                id="stage_id"
                value={form.stage_id}
                onChange={(e) => setForm({ ...form, stage_id: e.target.value })}
              >
                {(stagesByBoard.get(form.department) ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </div>
          </div>
          <div>
            <Label htmlFor="department">บอร์ด</Label>
            <Select
              id="department"
              value={form.department}
              onChange={(e) =>
                setForm({
                  ...form,
                  department: e.target.value,
                  stage_id: firstStageOf(e.target.value),
                })
              }
            >
              {boards.map((d) => (
                <option key={d.value} value={d.value}>
                  {d.label}
                </option>
              ))}
            </Select>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <Label htmlFor="company_id">บริษัท</Label>
              <Select
                id="company_id"
                value={form.company_id}
                onChange={(e) => setForm({ ...form, company_id: e.target.value })}
              >
                <option value="">— ไม่มี —</option>
                {companies.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </div>
            <div>
              <Label htmlFor="contact_id">ผู้ติดต่อ</Label>
              <Combobox
                id="contact_id"
                value={form.contact_id}
                onChange={(v) => setForm({ ...form, contact_id: v })}
                placeholder="— ไม่มี —"
                options={contacts.map((c) => ({ value: c.id, label: c.name }))}
              />
            </div>
          </div>
          <div>
            <Label htmlFor="expected_close_date">วันที่คาดว่าจะปิด</Label>
            <Input
              id="expected_close_date"
              type="date"
              value={form.expected_close_date}
              onChange={(e) =>
                setForm({ ...form, expected_close_date: e.target.value })
              }
            />
          </div>
          <div>
            <Label htmlFor="notes">หมายเหตุ</Label>
            <Textarea
              id="notes"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
          {/* The error sits with the buttons: they stay on screen while the
              form scrolls, so a failed save is seen wherever the reader is. */}
          <ModalFooter>
            {error ? (
              <p role="alert" className="text-destructive">
                {error}
              </p>
            ) : null}
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              ยกเลิก
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "กำลังบันทึก…" : editing ? "บันทึกการแก้ไข" : "เพิ่มดีล"}
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
}

/**
 * Its own component so typing a stage name re-renders this box alone — as
 * board state it re-rendered every column and card per keystroke.
 */
function AddStageBox({
  busy,
  onAdd,
}: {
  busy: boolean;
  onAdd: (name: string, clear: () => void) => void;
}) {
  const [name, setName] = useState("");
  function submit() {
    const nm = name.trim();
    if (!nm) return;
    onAdd(nm, () => setName(""));
  }
  return (
    <div className="flex w-64 shrink-0 snap-start flex-col">
      {/* The same two lines as a column's heading, the second one empty, so
          the box below starts level with the columns' drop zones. */}
      <div className="mb-2 px-1">
        <div className={cn(HEADING_LINE, "text-sm font-semibold text-muted-foreground")}>
          เพิ่มขั้นตอน
        </div>
        <div className={SUBLINE_MANAGED} aria-hidden />
      </div>
      <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border bg-muted/20 p-3">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="ชื่อขั้นตอนใหม่…"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              submit();
            }
          }}
        />
        <Button
          type="button"
          variant="secondary"
          onClick={submit}
          disabled={busy || !name.trim()}
        >
          <Plus className="h-4 w-4" /> เพิ่มขั้นตอน
        </Button>
        <p className="text-xs text-muted-foreground">
          ขั้นตอนใหม่จะอยู่ก่อน Won / Missed (ซึ่งเป็นขั้นตอนถาวร)
        </p>
      </div>
    </div>
  );
}

function Column({
  stage,
  deals,
  companyName,
  contactName,
  onAdd,
  onEdit,
  onDelete,
  canManageStages = false,
  stageBusy = false,
  canMoveLeft = false,
  canMoveRight = false,
  onRenameStage,
  onDeleteStage,
  onMoveStage,
}: {
  stage: Stage;
  deals: Deal[];
  companyName: (id: string | null) => string | undefined;
  contactName: (id: string | null) => string | undefined;
  onAdd: () => void;
  onEdit: (d: Deal) => void;
  onDelete: (d: Deal) => void;
  canManageStages?: boolean;
  stageBusy?: boolean;
  canMoveLeft?: boolean;
  canMoveRight?: boolean;
  onRenameStage?: (name: string) => void;
  onDeleteStage?: () => void;
  onMoveStage?: (dir: "left" | "right") => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const total = deals.reduce((s, d) => s + (d.value || 0), 0);

  // Inline rename (open, non-locked stages only).
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(stage.name);
  const editable = canManageStages && !stage.locked;
  function submitRename() {
    const nm = nameDraft.trim();
    setRenaming(false);
    if (nm && nm !== stage.name) onRenameStage?.(nm);
    else setNameDraft(stage.name);
  }

  return (
    <div className="flex w-72 shrink-0 snap-start flex-col lg:pointer-fine:min-h-0">
      <div className="group mb-2 px-1">
        <div className={HEADING_LINE}>
          <span
            className={cn(
              "h-2 w-2 shrink-0 rounded-full",
              stage.is_won
                ? "bg-green-500"
                : stage.is_lost
                  ? "bg-red-500"
                  : "bg-primary"
            )}
          />
          {renaming ? (
            // A plain input, focused as it appears: the tap on "rename" asked
            // for this field, and leaving it is what saves the name — unfocused
            // it would sit open with no way to finish.
            <input
              autoFocus
              aria-label="ชื่อขั้นตอน"
              enterKeyHint="done"
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onBlur={submitRename}
              onKeyDown={(e) => {
                if (e.key === "Enter") submitRename();
                if (e.key === "Escape") {
                  setNameDraft(stage.name);
                  setRenaming(false);
                }
              }}
              className="h-7 min-w-0 flex-1 rounded-md border border-input bg-card px-2 text-sm font-semibold focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-9"
            />
          ) : (
            <span className="truncate text-sm font-semibold">{stage.name}</span>
          )}
          {stage.locked ? (
            <Lock className="h-3 w-3 shrink-0 text-muted-foreground" aria-label="ขั้นตอนถาวร" />
          ) : null}
          <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
            {deals.length}
          </span>
        </div>
        {/* The total is on its own line so an admin sees it too: sharing the
            name's line, the stage buttons took its place. Indented to start
            under the name, past the dot. */}
        <div className={cn(canManageStages ? SUBLINE_MANAGED : SUBLINE, "pl-4")}>
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {formatCurrency(total)}
          </span>
          {editable && !renaming ? (
            <div className="row-actions flex shrink-0 items-center">
              <button
                type="button"
                disabled={stageBusy || !canMoveLeft}
                onClick={() => onMoveStage?.("left")}
                className={ICON_BUTTON}
                aria-label="เลื่อนซ้าย"
                title="เลื่อนซ้าย"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={stageBusy || !canMoveRight}
                onClick={() => onMoveStage?.("right")}
                className={ICON_BUTTON}
                aria-label="เลื่อนขวา"
                title="เลื่อนขวา"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={stageBusy}
                onClick={() => {
                  setNameDraft(stage.name);
                  setRenaming(true);
                }}
                className={ICON_BUTTON}
                aria-label="เปลี่ยนชื่อ"
                title="เปลี่ยนชื่อ"
              >
                <Pencil className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={stageBusy}
                onClick={() => onDeleteStage?.()}
                className={cn(ICON_BUTTON, "hover:bg-destructive/10 hover:text-destructive active:bg-destructive/20")}
                aria-label="ลบขั้นตอน"
                title="ลบขั้นตอน"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ) : null}
        </div>
      </div>

      <div
        ref={setNodeRef}
        className={cn(
          "flex min-h-[140px] flex-1 flex-col gap-2 rounded-lg border border-dashed border-transparent bg-muted/40 p-2 transition-colors",
          // Where the board is held to the window's height (a mouse), a long
          // column scrolls inside itself. The wheel is left to pass on to the
          // page at a column's end: on a short window the page still has a
          // little to scroll, and most of the screen is columns.
          "lg:pointer-fine:min-h-0 lg:pointer-fine:overflow-y-auto",
          isOver && "border-primary bg-accent"
        )}
      >
        {deals.map((d) => (
          <DealCard
            key={d.id}
            deal={d}
            companyName={companyName(d.company_id)}
            contactName={contactName(d.contact_id)}
            onEdit={() => onEdit(d)}
            onDelete={() => onDelete(d)}
          />
        ))}

        <button
          type="button"
          onClick={onAdd}
          className="flex min-h-9 shrink-0 items-center justify-center gap-1 rounded-md border border-dashed border-border px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-card hover:text-foreground active:bg-card/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11 pointer-coarse:text-sm"
        >
          <Plus className="h-4 w-4" /> เพิ่มดีล
        </button>
      </div>
    </div>
  );
}

function DealCard({
  deal,
  companyName,
  contactName,
  onEdit,
  onDelete,
}: {
  deal: Deal;
  companyName?: string;
  contactName?: string;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: deal.id });

  return (
    // The card itself stays where it is while it is dragged, dimmed, as the
    // gap it came from: the DragOverlay draws the one that moves. Moving this
    // one as well stretched the board's scroll area past its last column, and
    // the board then scrolled off into the empty space.
    <div ref={setNodeRef} className={cn("shrink-0", isDragging && "opacity-40")}>
      {/* The whole card opens the deal: the title is the button and its
          ::after is stretched over the card. The grip and the delete button
          sit above that layer. */}
      <div className="group relative rounded-md border border-border bg-card p-3 shadow-sm transition-colors has-[[data-card-body]:active]:bg-muted can-hover:has-[[data-card-body]:hover:not(:active)]:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))]">
        <div className="flex items-start gap-1">
          {/* The only place a drag starts, so the rest of the card still
              scrolls the page under a thumb. The negative margins let the
              target overhang the card's padding without making the card
              taller. */}
          <button
            type="button"
            {...listeners}
            {...attributes}
            className="relative z-[1] -my-2 -ml-2 inline-flex h-9 w-8 shrink-0 cursor-grab touch-none select-none items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-muted hover:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring active:cursor-grabbing pointer-coarse:-my-3 pointer-coarse:-ml-3 pointer-coarse:h-11 pointer-coarse:w-11"
            aria-label="ลากดีล"
            title="ลากเพื่อย้ายขั้นตอน"
          >
            <GripVertical className="h-4 w-4" />
          </button>
          <button
            type="button"
            data-card-body
            onClick={onEdit}
            className="min-w-0 flex-1 text-left after:absolute after:inset-0 after:rounded-md focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-ring"
          >
            <span className="block break-words text-sm font-medium leading-snug">
              {deal.title}
            </span>
          </button>
          <div className="row-actions relative z-[1] -my-2 -mr-2 flex shrink-0 pointer-coarse:-my-3 pointer-coarse:-mr-3">
            <button
              type="button"
              onClick={onDelete}
              className="inline-flex h-9 w-8 items-center justify-center rounded-md text-destructive transition-colors hover:bg-destructive/10 active:bg-destructive/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:w-11"
              aria-label="ลบดีล"
              title="ลบดีล"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        </div>
        <CardMeta companyName={companyName} contactName={contactName} />
        <div className="mt-2 text-sm font-semibold text-foreground">
          {formatCurrency(deal.value, deal.currency)}
        </div>
      </div>
    </div>
  );
}

function DealCardInner({
  deal,
  companyName,
  contactName,
}: {
  deal: Deal;
  companyName?: string;
  contactName?: string;
  dragging?: boolean;
}) {
  return (
    <div className="w-64 rotate-1 cursor-grabbing rounded-md border border-primary bg-card p-3 shadow-lg">
      <div className="break-words text-sm font-medium leading-snug">{deal.title}</div>
      <CardMeta companyName={companyName} contactName={contactName} />
      <div className="mt-2 text-sm font-semibold">
        {formatCurrency(deal.value, deal.currency)}
      </div>
    </div>
  );
}

function CardMeta({
  companyName,
  contactName,
}: {
  companyName?: string;
  contactName?: string;
}) {
  if (!companyName && !contactName) return null;
  return (
    <div className="mt-2 flex flex-col gap-1 text-xs text-muted-foreground">
      {companyName ? (
        <span className="flex min-w-0 items-center gap-1">
          <Building2 className="h-3 w-3 shrink-0" />
          <span className="truncate">{companyName}</span>
        </span>
      ) : null}
      {contactName ? (
        <span className="flex min-w-0 items-center gap-1">
          <User className="h-3 w-3 shrink-0" />
          <span className="truncate">{contactName}</span>
        </span>
      ) : null}
    </div>
  );
}
