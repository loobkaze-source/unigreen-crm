import { Loader2 } from "lucide-react";

/** A small wheel for one part of the chat, where LoadingScreen is too much. */
export function Spinner() {
  return <Loader2 role="status" aria-label="กำลังโหลด" className="h-5 w-5 animate-spin text-muted-foreground" />;
}
