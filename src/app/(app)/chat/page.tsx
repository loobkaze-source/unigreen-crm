import { getSessionContext, rows } from "@/lib/data";
import { displayUsername } from "@/lib/username";
import type { ChatPerson } from "@/lib/chat";
import { ChatView } from "./chat-view";

export const metadata = { title: "แชท" };

/** แชทภายใน — open to every role, technicians included. */
export default async function ChatPage() {
  const { supabase, org } = await getSessionContext();
  // organization_members has no FK to profiles, so it takes two steps (as /users).
  const members = rows(
    await supabase
      .from("organization_members")
      .select("user_id, app_role, app_roles")
      .eq("org_id", org.id)
  ) as { user_id: string; app_role: string | null; app_roles: string[] | null }[];
  const profiles = members.length
    ? (rows(
        await supabase
          .from("profiles")
          .select("id, full_name, email, avatar_url")
          .in("id", members.map((m) => m.user_id))
      ) as { id: string; full_name: string | null; email: string | null; avatar_url: string | null }[])
    : [];
  const roles = new Map(
    members.map((m) => [m.user_id, m.app_roles?.length ? m.app_roles : m.app_role ? [m.app_role] : []])
  );
  const people: ChatPerson[] = profiles
    .map((p) => ({
      id: p.id,
      name: p.full_name || displayUsername(p.email) || "ไม่มีชื่อ",
      avatar: p.avatar_url,
      roles: (roles.get(p.id) ?? []).join(", "),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, "th"));

  return <ChatView people={people} giphyKey={process.env.GIPHY_API_KEY || null} />;
}
