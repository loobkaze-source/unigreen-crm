import { redirect } from "next/navigation";
import { requireFullAccess } from "@/lib/page-access";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The Shell ATG asset review page, for signed-in office staff.
 *
 * The page is a self-contained file holding customer data, so it sits in the
 * private `private-pages` bucket (0078) rather than in this repository. The
 * path starts with the caller's own org id, so another workspace finds nothing.
 */
export async function GET() {
  const { org, mustChangePassword } = await requireFullAccess();
  if (mustChangePassword) redirect("/set-password");
  const { data, error } = await createAdminClient()
    .storage.from("private-pages")
    .download(`${org.id}/shell-asset-review.html`);
  if (error || !data) return new Response("ไม่พบหน้าตรวจข้อมูล", { status: 404 });
  return new Response(data, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Robots-Tag": "noindex",
    },
  });
}
