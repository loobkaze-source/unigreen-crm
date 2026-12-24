"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  Copy,
  KeyRound,
  Pencil,
  Search,
  Trash2,
  UserCog,
  UserPlus,
  AlertTriangle,
  Dices,
} from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Modal, ModalFooter } from "@/components/ui/modal";
import { EmptyState } from "@/components/ui/empty-state";
import {
  useDataTable,
  DataTableCardFilters,
  DataTableCardsFooter,
  DataTableFrame,
  DataTableHead,
  DataTableNoMatch,
  DataTableFilterToggle,
  DataTableSortSelect,
  listCardsClass,
  listTableClass,
  type ColumnDef,
} from "@/components/ui/data-table";
import type { ActionResult } from "@/lib/action-result";
import { USER_ROLES } from "@/lib/roles";
import { RoleMultiSelect } from "./role-multi-select";
import { displayUsername } from "@/lib/username";
import { generateTempPassword, tempPasswordProblem } from "@/lib/temp-password";
import { updateMember, createUser, resetUserPassword, removeMember, editMember } from "./actions";

type Member = {
  id: string;
  role: string;
  /** Every role this member holds. */
  app_roles: string[];
  name: string;
  email: string;
  /** The face they picked for themselves, if any. */
  avatarUrl: string | null;
};

/** The three things done to a member that are asked about first. */
type MemberDialog =
  | { kind: "edit"; member: Member }
  // The suggested password is made when the button is pressed, not while
  // the dialog draws itself.
  | { kind: "reset"; member: Member; suggested: string }
  | { kind: "remove"; member: Member };

const who = (m: Member) => m.name || displayUsername(m.email);

export function UsersView({
  members,
  canManage,
  keyReady,
}: {
  members: Member[];
  canManage: boolean;
  keyReady: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [savingId, setSavingId] = useState<string | null>(null);
  // What went wrong last, and where: "create" for the form, else a member's
  // id — so it is said beside the thing that failed.
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null);
  const [dialog, setDialog] = useState<MemberDialog | null>(null);
  const [query, setQuery] = useState("");

  // create-user form
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  // The last account created here, so its starting password can be copied
  // and handed over — it isn't shown anywhere else afterwards.
  const [created, setCreated] = useState<{ username: string; password: string } | null>(null);
  const [cuRoles, setCuRoles] = useState<string[]>(["Sales"]);

  const columns = useMemo<ColumnDef<Member>[]>(
    () => [
      {
        key: "user",
        header: "ผู้ใช้",
        sortAccessor: (m) => m.name || m.email,
        filter: { kind: "text", accessor: (m) => `${m.name} ${m.email}` },
      },
      {
        key: "role",
        header: "สิทธิ์ระบบ",
        sortAccessor: (m) => m.role,
        filter: { kind: "select", accessor: (m) => m.role },
      },
      {
        key: "app_roles",
        header: "บทบาท",
        sortAccessor: (m) => m.app_roles.join(", "),
        filter: {
          // Array accessor -> the row matches if ANY of its roles is picked.
          kind: "select",
          accessor: (m) => m.app_roles,
          options: USER_ROLES.map((r) => ({ value: r, label: r })),
        },
      },
      ...(canManage
        ? [
            {
              key: "_actions",
              header: "จัดการ",
              className: "text-right",
            } as ColumnDef<Member>,
          ]
        : []),
    ],
    [canManage]
  );
  // The one box reaches everything a member's row shows: name, login, system
  // role and roles.
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return members;
    return members.filter((m) =>
      `${m.name} ${displayUsername(m.email)} ${m.role} ${m.app_roles.join(" ")}`
        .toLowerCase()
        .includes(q)
    );
  }, [members, query]);
  const table = useDataTable(shown, columns, {
    initialSort: { key: "user", dir: "asc" },
  });

  function run(id: string, fn: () => Promise<ActionResult>) {
    setSavingId(id);
    setFailed(null);
    startTransition(async () => {
      const res = await fn();
      setSavingId(null);
      if (!res.ok) setFailed({ id, message: res.error });
      else router.refresh();
    });
  }

  function saveMember(m: Member, roles: string[]) {
    run(m.id, () => updateMember(m.id, roles));
  }

  function submitCreate() {
    if (!username.trim()) return;
    // Left blank → a random one. Never a shared default: anyone who knows it
    // could sign in first and claim the account.
    const pw = password || generateTempPassword();
    const problem = tempPasswordProblem(pw);
    if (problem) return setFailed({ id: "create", message: problem });
    const login = username.trim();
    run("create", async () => {
      const res = await createUser({
        username: login,
        fullName: name,
        password: pw,
        appRoles: cuRoles,
      });
      if (res.ok) {
        setCreated({ username: login, password: pw });
        setName("");
        setUsername("");
        setPassword("");
      }
      return res;
    });
  }

  /** A dialog's change went through: close it and show the new state. */
  function dialogDone() {
    setDialog(null);
    router.refresh();
  }

  return (
    <>
    <div className="space-y-6">
      <PageHeader
        title="ผู้ใช้และบทบาท"
        subtitle="แอดมินสร้างผู้ใช้ กำหนดบทบาท แก้ไขชื่อและชื่อผู้ใช้ และรีเซ็ตรหัสผ่านได้ที่นี่"
      />

      {canManage && !keyReady ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-800">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="min-w-0 break-words">
            ยังสร้าง/รีเซ็ตรหัสผู้ใช้ไม่ได้ — ต้องตั้งค่า{" "}
            <code className="rounded bg-amber-100 px-1 [overflow-wrap:anywhere] dark:bg-amber-900/60">
              SUPABASE_SERVICE_ROLE_KEY
            </code>{" "}
            ใน Netlify (Environment variables) และ{" "}
            <code className="rounded bg-amber-100 px-1 dark:bg-amber-900/60">.env.local</code> ก่อน
          </div>
        </div>
      ) : null}

      {/* Create user */}
      {canManage ? (
        <section className="rounded-lg border border-border bg-card p-4 shadow-sm sm:p-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <UserPlus className="h-4 w-4 text-primary" /> เพิ่มผู้ใช้ใหม่
          </h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div>
              <Label htmlFor="cu_name">ชื่อ-นามสกุล</Label>
              {/* Somebody else's name and login: the browser must not offer
                  the admin's own. */}
              <Input
                id="cu_name"
                placeholder="สมชาย ใจดี"
                autoComplete="off"
                autoCapitalize="words"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="cu_username">ชื่อผู้ใช้ (ใช้ล็อกอิน)</Label>
              <Input
                id="cu_username"
                type="text"
                placeholder="เช่น somchai"
                autoComplete="off"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="cu_password">รหัสผ่านเริ่มต้น</Label>
              <div className="flex gap-2">
                <Input
                  id="cu_password"
                  placeholder="เว้นว่าง = สุ่มให้"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  title="สุ่มรหัส"
                  aria-label="สุ่มรหัส"
                  onClick={() => setPassword(generateTempPassword())}
                >
                  <Dices className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div>
              <Label htmlFor="cu_roles">บทบาท</Label>
              <RoleMultiSelect id="cu_roles" value={cuRoles} onChange={setCuRoles} />
            </div>
            <div className="flex items-end">
              <Button className="w-full" onClick={submitCreate} disabled={!keyReady || (pending && savingId === "create")}>
                {pending && savingId === "create" ? "กำลังสร้าง…" : "สร้างผู้ใช้"}
              </Button>
            </div>
          </div>
          {failed?.id === "create" ? (
            <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
              {failed.message}
            </p>
          ) : null}
          <p className="mt-2 text-xs text-muted-foreground">
            ผู้ใช้ล็อกอินด้วยชื่อผู้ใช้ + รหัสเริ่มต้นนี้ (ไม่ต้องมีอีเมล) แล้วระบบจะบังคับให้ตั้งรหัสของตัวเองก่อนใช้งาน
          </p>
          {created ? (
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md border border-green-300 bg-green-50 px-3 py-2 text-sm text-green-900 dark:border-green-800 dark:bg-green-950 dark:text-green-100">
              <span className="min-w-0 break-words">
                สร้าง <b>{created.username}</b> แล้ว · รหัสเริ่มต้น{" "}
                <code className="select-all rounded bg-white/70 px-1.5 py-0.5 font-mono dark:bg-black/30">
                  {created.password}
                </code>
              </span>
              <span className="text-xs opacity-80">
                คัดลอกไปให้ผู้ใช้ — ออกจากหน้านี้แล้วจะดูรหัสนี้ไม่ได้อีก
              </span>
              <span className="ml-auto flex items-center gap-1">
                <CopyButton text={created.password} withLabel />
                <Button type="button" variant="ghost" size="sm" onClick={() => setCreated(null)}>
                  ปิด
                </Button>
              </span>
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Members. The container is what the list measures itself against:
          cards while it is narrow, the table once there is room. The dialogs
          are fixed to the screen and stay outside it. */}
      <div className="@container">
        {members.length ? (
          <div className="mb-3 flex flex-wrap items-center gap-2">
            {/* The search has the line to itself on a phone; the sort picker
                and the filter button share the one under it. */}
            <div className="relative w-full sm:min-w-[11rem] sm:max-w-xs sm:flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="ค้นหาชื่อ / ชื่อผู้ใช้ / บทบาท…"
                aria-label="ค้นหาผู้ใช้"
                enterKeyHint="search"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="pl-9"
              />
            </div>
            <DataTableSortSelect table={table} />
            <DataTableFilterToggle table={table} />
          </div>
        ) : null}
        {members.length === 0 ? (
          <EmptyState icon={UserCog} title="ยังไม่มีผู้ใช้" />
        ) : (
          <>
            <DataTableCardFilters table={table} sourceRows={members} />
            {/* Not the standard list card: what a member's row is for is the
                role picker, and a control cannot sit inside a card that is
                itself one tap target. Same surface, its own layout. */}
            <div className={listCardsClass}>
              {table.rows.map((m) => {
                const busy = pending && savingId === m.id;
                const isOwner = m.role === "owner";
                return (
                  <div
                    key={m.id}
                    className="min-w-0 rounded-lg border border-border bg-card p-3 shadow-sm"
                  >
                    <div className="flex items-center gap-3">
                      <Avatar name={who(m)} src={m.avatarUrl} />
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-medium">{m.name || "—"}</div>
                        <div className="truncate text-xs text-muted-foreground">
                          {displayUsername(m.email)}
                        </div>
                      </div>
                      <Badge tone={isOwner || m.role === "admin" ? "primary" : "muted"}>
                        {m.role}
                      </Badge>
                    </div>
                    <div className="mt-3">
                      <RoleMultiSelect
                        value={m.app_roles}
                        disabled={!canManage || isOwner || busy}
                        onChange={(roles) => saveMember(m, roles)}
                      />
                      {failed?.id === m.id ? (
                        <p role="alert" className="mt-1 break-words text-xs text-destructive">
                          {failed.message}
                        </p>
                      ) : null}
                    </div>
                    {canManage ? (
                      // Named, not icons alone: there is no hover under a
                      // thumb to say what a key or a pencil will do.
                      <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-border pt-2">
                        <Button
                          variant="ghost"
                          size="sm"
                          className="px-2"
                          title="แก้ไขชื่อและชื่อผู้ใช้"
                          disabled={!keyReady || busy}
                          onClick={() => setDialog({ kind: "edit", member: m })}
                        >
                          <Pencil className="h-4 w-4" /> แก้ไข
                        </Button>
                        {!isOwner ? (
                          <>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="px-2"
                              title="รีเซ็ตรหัสผ่าน"
                              disabled={!keyReady || busy}
                              onClick={() =>
                                setDialog({ kind: "reset", member: m, suggested: generateTempPassword() })
                              }
                            >
                              <KeyRound className="h-4 w-4" /> รีเซ็ตรหัส
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="ml-auto px-2 text-destructive hover:bg-destructive/10 hover:text-destructive active:text-destructive"
                              title="นำออกจากพื้นที่ทำงาน"
                              disabled={busy}
                              onClick={() => setDialog({ kind: "remove", member: m })}
                            >
                              <Trash2 className="h-4 w-4" /> นำออก
                            </Button>
                          </>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
              <DataTableCardsFooter table={table} />
            </div>

            <DataTableFrame table={table} className={listTableClass}>
              <DataTableHead
                table={table}
                sourceRows={members}
                headClassName="uppercase tracking-wide"
              />
              <tbody>
                {table.rows.map((m) => {
                  const busy = pending && savingId === m.id;
                  const isOwner = m.role === "owner";
                  return (
                    <tr key={m.id} className="border-b border-border last:border-0 hover:bg-muted/30">
                      <td className="px-4 py-3">
                        <div className="flex min-w-[11rem] items-center gap-3">
                          <Avatar name={who(m)} src={m.avatarUrl} />
                          <div className="min-w-0">
                            <div className="break-words font-medium">{m.name || "—"}</div>
                            <div className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                              {displayUsername(m.email)}
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={isOwner || m.role === "admin" ? "primary" : "muted"}>{m.role}</Badge>
                      </td>
                      <td className="px-4 py-3">
                        <RoleMultiSelect
                          value={m.app_roles}
                          disabled={!canManage || isOwner || busy}
                          onChange={(roles) => saveMember(m, roles)}
                          className="min-w-[10rem] max-w-[230px]"
                        />
                        {failed?.id === m.id ? (
                          <p role="alert" className="mt-1 max-w-[230px] break-words text-xs text-destructive">
                            {failed.message}
                          </p>
                        ) : null}
                      </td>
                      {canManage ? (
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1 pointer-coarse:gap-2">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="hover:text-primary"
                              title="แก้ไขชื่อและชื่อผู้ใช้"
                              aria-label={`แก้ไขข้อมูล ${who(m)}`}
                              disabled={!keyReady || busy}
                              onClick={() => setDialog({ kind: "edit", member: m })}
                            >
                              <Pencil className="h-4 w-4" />
                            </Button>
                            {!isOwner ? (
                              <>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="hover:text-primary"
                                  title="รีเซ็ตรหัสผ่าน"
                                  aria-label={`รีเซ็ตรหัสผ่าน ${who(m)}`}
                                  disabled={!keyReady || busy}
                                  onClick={() =>
                                    setDialog({ kind: "reset", member: m, suggested: generateTempPassword() })
                                  }
                                >
                                  <KeyRound className="h-4 w-4" />
                                </Button>
                                {/* Set apart from the two beside it: this is
                                    the one that cannot be taken back. */}
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  className="ml-2 hover:bg-destructive/10 hover:text-destructive"
                                  title="นำออกจากพื้นที่ทำงาน"
                                  aria-label={`นำ ${who(m)} ออกจากพื้นที่ทำงาน`}
                                  disabled={busy}
                                  onClick={() => setDialog({ kind: "remove", member: m })}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </>
                            ) : null}
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
                <DataTableNoMatch table={table} />
              </tbody>
            </DataTableFrame>
          </>
        )}
      </div>

      {!canManage ? (
        <p className="text-xs text-muted-foreground">
          * เฉพาะเจ้าของ/แอดมินเท่านั้นที่จัดการผู้ใช้ได้
        </p>
      ) : null}
    </div>

      {/* Mounted only while open, so each starts from the member it is for —
          and outside the spaced column above, whose gaps are not theirs. */}
      {dialog?.kind === "edit" ? (
        <EditDialog member={dialog.member} onClose={() => setDialog(null)} onDone={dialogDone} />
      ) : null}
      {dialog?.kind === "reset" ? (
        <ResetPasswordDialog
          member={dialog.member}
          suggested={dialog.suggested}
          onClose={() => setDialog(null)}
          onDone={dialogDone}
        />
      ) : null}
      {dialog?.kind === "remove" ? (
        <RemoveDialog member={dialog.member} onClose={() => setDialog(null)} onDone={dialogDone} />
      ) : null}
    </>
  );
}

type DialogProps = { member: Member; onClose: () => void; onDone: () => void };

/**
 * A member's name and the name they sign in with. Their password stays as it
 * is. The owner's login cannot be changed here, only their name.
 */
function EditDialog({ member, onClose, onDone }: DialogProps) {
  const currentLogin = displayUsername(member.email);
  const isOwner = member.role === "owner";
  const [fullName, setFullName] = useState(member.name);
  const [login, setLogin] = useState(currentLogin);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Not while the change is on its way: closed then, a failure would come
  // back to a dialog that is no longer there to say so.
  const close = () => {
    if (!pending) onClose();
  };
  const loginChanged = !isOwner && login.trim().toLowerCase() !== currentLogin.toLowerCase();

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const name = fullName.trim();
    if (!name) return setError("กรุณากรอกชื่อ-นามสกุล");
    if (!isOwner && !login.trim()) return setError("กรุณากรอกชื่อผู้ใช้");
    // The same again: there is nothing to change.
    if (name === member.name && !loginChanged) return onClose();
    setError(null);
    startTransition(async () => {
      const res = await editMember(member.id, {
        fullName: name,
        ...(loginChanged ? { username: login.trim() } : {}),
      });
      if (!res.ok) return setError(res.error);
      onDone();
    });
  }

  return (
    <Modal
      open
      onClose={close}
      title="แก้ไขข้อมูลผู้ใช้"
      description={who(member)}
      size="sm"
    >
      <form onSubmit={submit} className="space-y-4">
        <div>
          <Label htmlFor="edit_name">ชื่อ-นามสกุล</Label>
          <Input
            id="edit_name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            maxLength={100}
            autoComplete="off"
            autoCapitalize="words"
            autoFocus
          />
        </div>
        <div>
          <Label htmlFor="edit_login">ชื่อผู้ใช้ (ใช้ล็อกอิน)</Label>
          <Input
            id="edit_login"
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            disabled={isOwner}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="done"
          />
          <p className="mt-2 break-words text-xs text-muted-foreground">
            {isOwner ? (
              "ชื่อผู้ใช้ของเจ้าของระบบเปลี่ยนไม่ได้"
            ) : loginChanged ? (
              <>
                ต้องใช้ชื่อใหม่ล็อกอินแทน &quot;{currentLogin}&quot; — รหัสผ่านเดิมยังใช้ได้ แจ้งผู้ใช้ด้วย
              </>
            ) : (
              "ถ้าเปลี่ยน ผู้ใช้ต้องล็อกอินด้วยชื่อใหม่ รหัสผ่านเดิมยังใช้ได้"
            )}
          </p>
        </div>
        <ModalFooter>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="button" variant="secondary" disabled={pending} onClick={close}>
            ยกเลิก
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "กำลังบันทึก…" : "บันทึก"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/**
 * A new temporary password for a member. It is on screen only here: once it
 * is saved nothing shows it again, so the way to copy it sits beside it.
 */
function ResetPasswordDialog({
  member,
  suggested,
  onClose,
  onDone,
}: DialogProps & { suggested: string }) {
  const [value, setValue] = useState(suggested);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Held open while the save is on its way, so a failure has somewhere to show.
  const close = () => {
    if (!pending) onClose();
  };

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = tempPasswordProblem(value);
    if (problem) return setError(problem);
    setError(null);
    startTransition(async () => {
      const res = await resetUserPassword(member.id, value);
      if (!res.ok) return setError(res.error);
      onDone();
    });
  }

  return (
    <Modal
      open
      onClose={close}
      title="รีเซ็ตรหัสผ่าน"
      description={`ตั้งรหัสชั่วคราวใหม่ให้ ${who(member)}`}
      size="sm"
    >
      <form onSubmit={submit}>
        <Label htmlFor="reset_password">รหัสชั่วคราว</Label>
        <div className="flex gap-2">
          <Input
            id="reset_password"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className="font-mono"
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            title="สุ่มรหัส"
            aria-label="สุ่มรหัส"
            onClick={() => setValue(generateTempPassword())}
          >
            <Dices className="h-4 w-4" />
          </Button>
          <CopyButton text={value} />
        </div>
        <p className="mt-2 break-words text-xs text-muted-foreground">
          ผู้ใช้จะต้องตั้งรหัสของตัวเองอีกครั้งตอนล็อกอิน — คัดลอกรหัสนี้ไปให้ผู้ใช้ก่อนกดบันทึก
        </p>
        <ModalFooter>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="button" variant="secondary" disabled={pending} onClick={close}>
            ยกเลิก
          </Button>
          <Button type="submit" disabled={pending}>
            {pending ? "กำลังบันทึก…" : "บันทึก"}
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}

/** Asked before a member is taken out of the workspace. */
function RemoveDialog({ member, onClose, onDone }: DialogProps) {
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  // Held open while the removal is on its way, so a failure has somewhere to show.
  const close = () => {
    if (!pending) onClose();
  };

  function confirmRemove() {
    setError(null);
    startTransition(async () => {
      const res = await removeMember(member.id);
      if (!res.ok) return setError(res.error);
      onDone();
    });
  }

  return (
    <Modal open onClose={close} title="นำออกจากพื้นที่ทำงาน" size="sm">
      <p className="break-words text-sm">นำ {who(member)} ออกจากพื้นที่ทำงาน?</p>
      <ModalFooter>
        {error ? (
          <p role="alert" className="text-destructive">
            {error}
          </p>
        ) : null}
        <Button type="button" variant="secondary" disabled={pending} onClick={close}>
          ยกเลิก
        </Button>
        <Button type="button" variant="destructive" disabled={pending} onClick={confirmRemove}>
          {pending ? "กำลังนำออก…" : "นำออก"}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

/**
 * Puts a password on the clipboard and says so for a moment. Where there is
 * no clipboard to write to (an insecure origin, a refused permission) it does
 * nothing: the text is still on screen to be selected by hand.
 */
function CopyButton({ text, withLabel = false }: { text: string; withLabel?: boolean }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  const icon = copied ? (
    <Check className="h-4 w-4 text-success" />
  ) : (
    <Copy className="h-4 w-4" />
  );
  return withLabel ? (
    <Button type="button" variant="outline" size="sm" onClick={copy}>
      {icon} {copied ? "คัดลอกแล้ว" : "คัดลอก"}
    </Button>
  ) : (
    <Button
      type="button"
      variant="outline"
      size="icon"
      title="คัดลอกรหัส"
      aria-label={copied ? "คัดลอกแล้ว" : "คัดลอกรหัส"}
      onClick={copy}
    >
      {icon}
    </Button>
  );
}
