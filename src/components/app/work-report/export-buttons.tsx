"use client";

import { useState } from "react";
import { FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { type Cell, toCsv } from "./csv";

/** Rows → a file the browser saves. Built here, so nothing waits on the server. */
function download(rows: Cell[][], filename: string) {
  const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Some browsers start the save after click() returns; give them the URL a moment longer.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export type CsvFile = { label: string; filename: string; rows: Cell[][] };

/** ดาวน์โหลด Excel (one button per file) and print / save as PDF. */
export function ExportButtons({ files, printable = true }: { files: CsvFile[]; printable?: boolean }) {
  const [printing, setPrinting] = useState(false);

  // Same trick as the service report's print bar: let the label repaint before
  // print() blocks the page, or the button looks like it did nothing.
  function print() {
    if (printing) return;
    setPrinting(true);
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        try {
          window.print();
        } finally {
          setPrinting(false);
        }
      })
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      {files.map((f) => (
        <button
          key={f.filename}
          type="button"
          onClick={() => download(f.rows, f.filename)}
          className="inline-flex h-(--control-h) items-center gap-2 whitespace-nowrap rounded-md border border-border bg-card px-3 text-sm font-medium shadow-sm transition-colors hover:bg-muted active:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background"
        >
          <FileSpreadsheet className="h-4 w-4 text-success" />
          {f.label}
        </button>
      ))}
      {printable ? (
        <button
          type="button"
          onClick={print}
          disabled={printing}
          className="inline-flex h-(--control-h) items-center gap-2 whitespace-nowrap rounded-md bg-primary px-3 text-sm font-semibold text-primary-foreground shadow-sm transition-colors hover:bg-primary/90 active:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:opacity-70"
        >
          {printing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
          {printing ? "กำลังเตรียม…" : "พิมพ์ / บันทึก PDF"}
        </button>
      ) : null}
    </div>
  );
}
