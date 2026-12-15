"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Plus, X } from "lucide-react";
import { PageHeader } from "@/components/app/page-header";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import type { ActionResult } from "@/lib/action-result";
import { boardsFor } from "@/lib/departments";
import { displayUsername } from "@/lib/username";
import { assignToBoard, unassignFromBoard } from "./actions";

export type OrgUser = {
  user_id: string;
  name: string;
  email: string;
  app_roles: string[];
};
export type Assignment = { id: string; board_key: string; user_id: string };

export function BoardAssignView({
  boardType,
  title,
  subtitle,
  users,
  assignments,
  eligibleRoles,
}: {
  boardType: "pipeline" | "service";
  title: string;
  subtitle: string;
  users: OrgUser[];
  assignments: Assignment[];
  eligibleRoles: readonly string[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  // What went wrong last, and on which board — said on that board's card.
  const [failed, setFailed] = useState<{ board: string; message: string } | null>(null);

  const eligible = users.filter((u) => u.app_roles.some((r) => eligibleRoles.includes(r)));
  const userById = new Map(users.map((u) => [u.user_id, u]));

  function run(key: string, board: string, fn: () => Promise<ActionResult>) {
    setBusyKey(key);
    setFailed(null);
    startTransition(async () => {
      const res = await fn();
      setBusyKey(null);
      if (!res.ok) setFailed({ board, message: res.error });
      else router.refresh();
    });
  }

  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} />

      {/* Columns by the room the boards actually have, not the window's: with
          the sidebar open a 1024px window leaves them 700px. */}
      <div className="@container">
        <div className="grid grid-cols-1 gap-4 @2xl:grid-cols-2 @4xl:grid-cols-3">
          {boardsFor(boardType).map((dept) => {
            const rows = assignments.filter((a) => a.board_key === dept.value);
            const assignedIds = new Set(rows.map((r) => r.user_id));
            const addable = eligible.filter((u) => !assignedIds.has(u.user_id));
            return (
              <div
                key={dept.value}
                className="min-w-0 rounded-lg border border-border bg-card p-4 shadow-sm"
              >
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="min-w-0 break-words text-sm font-semibold">{dept.label}</h2>
                  <Badge tone="muted">{rows.length} คน</Badge>
                </div>

                <div className="space-y-2">
                  {rows.length === 0 ? (
                    <p className="py-2 text-xs text-muted-foreground">ยังไม่มีผู้ใช้ในบอร์ดนี้</p>
                  ) : (
                    rows.map((r) => {
                      const u = userById.get(r.user_id);
                      const label = u?.name || displayUsername(u?.email) || "?";
                      return (
                        <div
                          key={r.id}
                          className="flex items-center gap-2 rounded-md bg-muted/40 py-1 pl-2 pr-1"
                        >
                          <Avatar name={label} className="h-8 w-8" />
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium">{u?.name || "—"}</div>
                            <div className="truncate text-xs text-muted-foreground">
                              {u?.app_roles.join(" · ")}
                            </div>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="hover:bg-destructive/10 hover:text-destructive"
                            title="นำออกจากบอร์ด"
                            aria-label={`นำ ${label} ออกจากบอร์ด ${dept.label}`}
                            disabled={pending && busyKey === r.id}
                            onClick={() => run(r.id, dept.value, () => unassignFromBoard(r.id))}
                          >
                            <X className="h-4 w-4" />
                          </Button>
                        </div>
                      );
                    })
                  )}
                </div>

                <div className="mt-3 flex items-center gap-2">
                  <Plus className="h-4 w-4 shrink-0 text-muted-foreground" />
                  <Select
                    value=""
                    aria-label={`เพิ่มผู้ใช้เข้าบอร์ด ${dept.label}`}
                    disabled={addable.length === 0 || (pending && busyKey === dept.value)}
                    onChange={(e) => {
                      const uid = e.target.value;
                      if (uid)
                        run(dept.value, dept.value, () =>
                          assignToBoard({ boardType, boardKey: dept.value, userId: uid })
                        );
                    }}
                    className="flex-1"
                  >
                    <option value="">
                      {addable.length === 0 ? "— ไม่มีผู้ใช้ให้เพิ่ม —" : "+ เพิ่มผู้ใช้เข้าบอร์ด"}
                    </option>
                    {addable.map((u) => (
                      <option key={u.user_id} value={u.user_id}>
                        {(u.name || displayUsername(u.email)) + " · " + u.app_roles.join(", ")}
                      </option>
                    ))}
                  </Select>
                </div>
                {failed?.board === dept.value ? (
                  <p role="alert" className="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                    {failed.message}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>

      <p className="mt-4 text-xs text-muted-foreground">
        มีเฉพาะผู้ใช้บทบาท {eligibleRoles.join(" / ")} ให้เลือกเข้าบอร์ด
      </p>
    </div>
  );
}
