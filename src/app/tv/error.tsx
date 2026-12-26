"use client";

import { useEffect } from "react";

/** Nobody is standing at the TV to press ลองใหม่, so it tries again by itself. */
export default function TvError() {
  useEffect(() => {
    const t = setTimeout(() => window.location.reload(), 30_000);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="dark fixed inset-0 flex flex-col items-center justify-center gap-4 bg-background text-center text-foreground">
      <h1 className="text-4xl font-semibold">โหลดข้อมูลไม่สำเร็จ</h1>
      <p className="text-2xl text-muted-foreground">จะลองใหม่อัตโนมัติใน 30 วินาที</p>
    </div>
  );
}
