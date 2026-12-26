import type { Metadata } from "next";
import { isTvPasswordSet, tvAccess } from "./access";
import { loadTv, parseBoard } from "./load";
import { TvLogin } from "./tv-login";
import { TvView } from "./tv-view";
import "./tv.css";

export const metadata: Metadata = { title: "จอ TV งานบริการ", robots: { index: false, follow: false } };

/**
 * The service wall screen. Outside the (app) group on purpose: no sidebar, no
 * bars, the whole of the TV. Opens with TV_PASSWORD or a
 * signed-in office account; access.ts decides.
 *
 * ?board=SER shows one board; ?sec=20 sets how long each slide stays up.
 */
export default async function TvPage({
  searchParams,
}: {
  searchParams: Promise<{ board?: string | string[]; sec?: string | string[] }>;
}) {
  const access = await tvAccess();
  if (!access) return <TvLogin withPassword={isTvPasswordSet()} />;
  const { board, sec } = await searchParams;
  const seconds = Math.min(120, Math.max(5, Number(sec) || 15));
  const initial = await loadTv(access.supabase, access.orgId, parseBoard(board), new Date());
  return <TvView initial={initial} seconds={seconds} />;
}
