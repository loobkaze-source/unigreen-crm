"use client";

import { useState } from "react";
import { Check, LogOut, UserPlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal, ModalFooter } from "@/components/ui/modal";
import { GONE, type ChatPerson, type ChatRoom } from "@/lib/chat";

function PeoplePicker({
  people,
  picked,
  onChange,
}: {
  people: ChatPerson[];
  picked: string[];
  onChange: (ids: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const wanted = search.trim().toLowerCase();
  const shown = people.filter((p) => !wanted || `${p.name} ${p.roles}`.toLowerCase().includes(wanted));
  const all = shown.length > 0 && shown.every((p) => picked.includes(p.id));
  return (
    <div className="space-y-2">
      <Input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="ค้นหาชื่อหรือตำแหน่ง"
        aria-label="ค้นหาคน"
        autoFocus
      />
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>เลือกแล้ว {picked.length} คน</span>
        <button
          type="button"
          disabled={!shown.length}
          onClick={() => {
            const ids = shown.map((p) => p.id);
            onChange(all ? picked.filter((id) => !ids.includes(id)) : [...new Set([...picked, ...ids])]);
          }}
          className="rounded px-2 py-1 text-primary hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          {all ? "ไม่เลือกทั้งหมด" : "เลือกทั้งหมด"}
        </button>
      </div>
      <ul className="max-h-[40vh] overflow-y-auto overscroll-contain rounded-md border border-border">
        {shown.map((p) => {
          const on = picked.includes(p.id);
          return (
            <li key={p.id}>
              <button
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => onChange(on ? picked.filter((id) => id !== p.id) : [...picked, p.id])}
                className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/60 focus-visible:bg-muted focus-visible:outline-none"
              >
                <Avatar name={p.name} src={p.avatar} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{p.name}</span>
                  <span className="block truncate text-xs text-muted-foreground">{p.roles}</span>
                </span>
                <span
                  aria-hidden
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded border",
                    on ? "border-primary bg-primary text-primary-foreground" : "border-input"
                  )}
                >
                  {on ? <Check className="h-3.5 w-3.5" /> : null}
                </span>
              </button>
            </li>
          );
        })}
        {shown.length === 0 ? (
          <li className="px-3 py-6 text-center text-sm text-muted-foreground">ไม่พบคนที่ค้นหา</li>
        ) : null}
      </ul>
    </div>
  );
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p role="alert" className="text-sm text-destructive">
      {text}
    </p>
  ) : null;
}

/** One person makes a private talk; two or more make a group, which needs a name. */
export function NewChatModal({
  people,
  onClose,
  onOpened,
}: {
  people: ChatPerson[];
  onClose: () => void;
  onOpened: (room: string) => Promise<void>;
}) {
  const [picked, setPicked] = useState<string[]>([]);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const group = picked.length > 1;

  async function start(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const supabase = createClient();
    const { data, error } = group
      ? await supabase.rpc("chat_create_group", { p_name: name, p_users: picked })
      : await supabase.rpc("chat_open_dm", { p_other: picked[0] });
    if (error) setError(error.message);
    else await onOpened(data as string);
    setBusy(false);
  }

  return (
    <Modal open onClose={onClose} title="แชทใหม่" description="เลือก 1 คนเพื่อคุยส่วนตัว หรือหลายคนเพื่อตั้งกลุ่ม">
      <form onSubmit={start} className="space-y-4">
        <PeoplePicker people={people} picked={picked} onChange={setPicked} />
        {group ? (
          <div className="space-y-1.5">
            <Label htmlFor="chat-group-name">ชื่อกลุ่ม</Label>
            <Input
              id="chat-group-name"
              value={name}
              maxLength={80}
              onChange={(e) => setName(e.target.value)}
              placeholder="เช่น ทีมช่างภาคเหนือ"
            />
          </div>
        ) : null}
        <Problem text={error} />
        <ModalFooter>
          <Button type="button" variant="secondary" onClick={onClose}>
            ยกเลิก
          </Button>
          <Button type="submit" disabled={busy || !picked.length || (group && !name.trim())}>
            {group ? "สร้างกลุ่ม" : "เริ่มแชท"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

export function GroupModal({
  room,
  me,
  people,
  onClose,
  onChanged,
  onLeft,
}: {
  room: ChatRoom;
  me: string;
  people: Map<string, ChatPerson>;
  onClose: () => void;
  onChanged: () => Promise<void>;
  onLeft: () => void;
}) {
  const [name, setName] = useState(room.name ?? "");
  const [adding, setAdding] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inside = new Set(room.members.map((m) => m.id));

  async function run(fn: string, args: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const { error } = await createClient().rpc(fn, args);
    if (error) setError(error.message);
    else await onChanged();
    setBusy(false);
    return !error;
  }

  return (
    <Modal open onClose={onClose} title={adding ? "เพิ่มคนเข้ากลุ่ม" : "ข้อมูลกลุ่ม"}>
      {adding ? (
        <div className="space-y-4">
          <PeoplePicker people={[...people.values()].filter((p) => !inside.has(p.id))} picked={picked} onChange={setPicked} />
          <p className="text-xs text-muted-foreground">คนที่เพิ่มเข้ามาจะเห็นข้อความเก่าทั้งหมดในกลุ่ม</p>
          <Problem text={error} />
          <ModalFooter>
            <Button variant="secondary" onClick={() => setAdding(false)}>
              กลับ
            </Button>
            <Button
              disabled={busy || !picked.length}
              onClick={async () => {
                if (!(await run("chat_add_members", { p_room: room.id, p_users: picked }))) return;
                setPicked([]);
                setAdding(false);
              }}
            >
              เพิ่ม {picked.length || ""} คน
            </Button>
          </ModalFooter>
        </div>
      ) : (
        <div className="space-y-4">
          <form
            className="space-y-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              void run("chat_rename", { p_room: room.id, p_name: name });
            }}
          >
            <Label htmlFor="chat-rename">ชื่อกลุ่ม</Label>
            <div className="flex gap-2">
              <Input id="chat-rename" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
              <Button type="submit" variant="secondary" disabled={busy || !name.trim() || name.trim() === room.name}>
                บันทึก
              </Button>
            </div>
          </form>
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <span className="text-sm font-medium">สมาชิก {room.members.length} คน</span>
              <Button size="sm" variant="secondary" onClick={() => setAdding(true)}>
                <UserPlus className="h-4 w-4" /> เพิ่มคน
              </Button>
            </div>
            <ul className="max-h-[40vh] overflow-y-auto overscroll-contain rounded-md border border-border">
              {room.members.map((m) => {
                const p = people.get(m.id);
                return (
                  <li key={m.id} className="flex items-center gap-3 px-3 py-2">
                    <Avatar name={p?.name ?? GONE} src={p?.avatar} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm">
                        {p?.name ?? GONE}
                        {m.id === me ? " (คุณ)" : ""}
                      </span>
                      <span className="block truncate text-xs text-muted-foreground">{p?.roles}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
          <Problem text={error} />
          <ModalFooter>
            <Button
              variant="outline"
              className="mr-auto text-destructive"
              disabled={busy}
              onClick={async () => {
                if (!confirm(`ออกจากกลุ่ม "${room.name}"?`)) return;
                if (await run("chat_leave", { p_room: room.id })) onLeft();
              }}
            >
              <LogOut className="h-4 w-4" /> ออกจากกลุ่ม
            </Button>
            <Button variant="secondary" onClick={onClose}>
              ปิด
            </Button>
          </ModalFooter>
        </div>
      )}
    </Modal>
  );
}
