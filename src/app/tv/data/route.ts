import type { NextRequest } from "next/server";
import { tvAccess } from "../access";
import { loadTv, parseBoard } from "../load";

/**
 * What an open wall screen asks for once a minute. A plain JSON read rather
 * than router.refresh(): when the network drops, the screen keeps what it has
 * and tries again, where a failed refresh would leave an error page on the
 * wall until someone came with a keyboard.
 */
export async function GET(request: NextRequest) {
  const headers = { "Cache-Control": "private, no-store" };
  const access = await tvAccess();
  if (!access) return Response.json({ error: "signed-out" }, { status: 401, headers });
  const board = parseBoard(request.nextUrl.searchParams.get("board"));
  return Response.json(await loadTv(access.supabase, access.orgId, board, new Date()), { headers });
}
