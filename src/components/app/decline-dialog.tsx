"use client";

import { useRef, useState, useTransition } from "react";
import { Loader2 } from "lucide-react";
import { Modal, ModalFooter } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Textarea } from "@/components/ui/textarea";
import { declineWorkOrder } from "@/app/(app)/work-orders/actions";

/** The reasons that come up most, one tap each; anything else is typed. */
const QUICK_REASONS = ["ติดงานอื่นในเวลานั้น", "ลา / ป่วย", "เดินทางไปไม่ทัน", "ไม่ถนัดงานประเภทนี้"];

/**
 * Turning a job down, with the reason the dispatcher will read. The reason is
 * required: a bare "no" tells them nothing about who to give it to instead.
 */
export function DeclineDialog({
  job,
  technicianName,
  onClose,
  onDeclined,
}: {
  /** The job being declined; null keeps the dialog closed. */
  job: { id: string; label: string } | null;
  /** Set when the office records it for them: whose refusal this is. */
  technicianName?: string;
  onClose: () => void;
  onDeclined: () => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);

  // A tapped reason is an answer like a typed one, but setting state fires no
  // DOM event. The dialog counts edits by the change events that reach it, so
  // one is sent by hand; otherwise a stray tap outside would close a filled
  // dialog without asking.
  function pick(q: string) {
    setReason(q);
    formRef.current?.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function close() {
    if (pending) return;
    setReason("");
    setError(null);
    onClose();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!job) return;
    if (!reason.trim()) return setError("กรุณาระบุเหตุผล");
    setError(null);
    startTransition(async () => {
      try {
        const res = await declineWorkOrder(job.id, reason);
        if (!res.ok) return setError(res.error);
      } catch {
        // Thrown rather than returned: the server never ran it, most often
        // because a new version went live while this page was open. Say so
        // instead of dropping the technician onto the error screen.
        return setError("ระบบเพิ่งอัปเดต — กรุณาโหลดหน้านี้ใหม่แล้วกดปฏิเสธอีกครั้ง");
      }
      setReason("");
      onDeclined();
    });
  }

  return (
    <Modal
      open={job !== null}
      onClose={close}
      title="ปฏิเสธงาน"
      description={
        !job
          ? undefined
          : technicianName
            ? `${job.label} — บันทึกว่า ${technicianName} ปฏิเสธงานนี้ และเอาชื่อออกจากใบงาน`
            : `${job.label} — งานจะถูกส่งกลับไปให้ผู้จ่ายงานมอบหมายช่างคนใหม่`
      }
    >
      <form ref={formRef} onSubmit={submit} className="space-y-3">
        {/* Wrapped, not one swiping line: all four have to be in sight for
            declining to be two taps. A full thumb's height each under a
            finger, since this is answered on site, one-handed. */}
        <div role="group" aria-label="เหตุผลที่พบบ่อย" className="flex flex-wrap gap-2">
          {QUICK_REASONS.map((q) => (
            <Chip
              key={q}
              active={reason === q}
              onClick={() => pick(q)}
              className="pointer-coarse:h-11"
            >
              {q}
            </Chip>
          ))}
        </div>
        {/* Textarea takes autoFocus only under a mouse. On a phone the keyboard
            stays down until the box is tapped, so the reasons above and the
            buttons below are all on screen when the dialog opens. */}
        <Textarea
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="เหตุผลที่ปฏิเสธ (จำเป็น)"
          aria-label="เหตุผลที่ปฏิเสธ"
          rows={3}
          maxLength={500}
          autoFocus
        />
        <ModalFooter>
          {error ? (
            <p role="alert" className="text-destructive">
              {error}
            </p>
          ) : null}
          <Button type="button" variant="ghost" onClick={close} disabled={pending}>
            ยกเลิก
          </Button>
          <Button type="submit" variant="destructive" disabled={pending || !reason.trim()}>
            {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            ปฏิเสธงาน
          </Button>
        </ModalFooter>
      </form>
    </Modal>
  );
}
