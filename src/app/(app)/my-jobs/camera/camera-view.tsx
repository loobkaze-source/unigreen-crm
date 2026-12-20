"use client";

import { useState } from "react";
import { Camera } from "lucide-react";
import { StampCamera } from "@/components/app/stamp-camera";
import { Button } from "@/components/ui/button";

export function CameraView() {
  const [open, setOpen] = useState(true);
  const [saved, setSaved] = useState(0);

  return (
    <>
      <p role="status" className="mb-3 text-sm font-medium text-primary empty:mb-0">
        {saved ? `บันทึก ${saved} รูปลงเครื่องแล้ว` : null}
      </p>
      <Button onClick={() => setOpen(true)}>
        <Camera className="h-4 w-4" /> เปิดกล้อง
      </Button>
      {open ? (
        <StampCamera
          onClose={(n) => {
            setOpen(false);
            setSaved(n);
          }}
        />
      ) : null}
    </>
  );
}
