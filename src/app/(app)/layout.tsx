import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app/app-shell";
import { SIDEBAR_COOKIE } from "@/lib/sidebar-state";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getSessionContext } from "@/lib/data";
import { displayUsername } from "@/lib/username";
import { skinFor } from "@/lib/skins";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (!isSupabaseConfigured()) redirect("/setup");

  const { profile, email, org, appRoles, isAdmin, mustChangePassword } =
    await getSessionContext();

  // Force a password change before any app page is reachable.
  if (mustChangePassword) redirect("/set-password");

  const sidebarCollapsed = (await cookies()).get(SIDEBAR_COOKIE)?.value === "1";

  return (
    <AppShell
      user={{
        name: profile?.full_name || displayUsername(email) || "User",
        email: displayUsername(email),
        avatarUrl: profile?.avatar_url ?? null,
      }}
      orgName={org.name}
      appRoles={appRoles}
      isAdmin={isAdmin}
      initialCollapsed={sidebarCollapsed}
      skin={skinFor(email)}
    >
      {children}
    </AppShell>
  );
}
