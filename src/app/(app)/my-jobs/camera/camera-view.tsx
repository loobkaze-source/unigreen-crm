"use client";

import { useState } from "react";
import { Camera } from "lucide-react";
import { StampCamera } from "@/components/app/stamp-camera";
import { fmtDateTime } from "@/lib/format";

type CameraJob = {
  id: string;
  code: string;
  title: string;
  place: string | null;
  scheduledStart: string | null;
};

export function CameraView({ jobs }: { jobs: CameraJob[] }) {
  const [job, setJob] = useState<CameraJob | null>(null);
  const [note, setNote] = useState("");

  return (
    <>
      <p role="status" className={note ? "mb-3 text-sm font-medium text-primary" : "sr-only"}>
        {note}
      </p>
      <ul className="space-y-2">
        {jobs.map((j) => (
          <li key={j.id}>
            <button
              type="button"
              onClick={() => {
                setNote("");
                setJob(j);
              }}
              className="flex w-full items-center gap-3 rounded-lg border border-border bg-card p-4 text-left shadow-sm transition-colors hover:bg-muted active:bg-border/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="min-w-0 flex-1">
                <div className="break-words font-medium">{j.title}</div>
                <div className="break-words text-sm text-muted-foreground">
                  {[j.code, j.place, fmtDateTime(j.scheduledStart)].filter(Boolean).join(" · ")}
                </div>
              </div>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-primary">
                <Camera className="h-5 w-5" />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {job ? (
        <StampCamera
          jobId={job.id}
          jobLabel={`${job.code} · ${job.title}`}
          onClose={(saved) => {
            setJob(null);
            if (saved) setNote(`บันทึก ${saved} รูปของ ${job.code} ลงเครื่องแล้ว`);
          }}
        />
      ) : null}
    </>
  );
}
