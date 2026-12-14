import { getSessionContext } from "@/lib/data";
import { displayUsername } from "@/lib/username";
import { AccountView } from "./account-view";

export default async function AccountPage() {
  const { profile, email, appRoles, isAdmin } = await getSessionContext();
  return (
    <AccountView
      name={profile?.full_name || displayUsername(email) || "ผู้ใช้"}
      email={displayUsername(email)}
      appRole={isAdmin ? "admin" : appRoles.join(" · ") || "—"}
      avatarUrl={profile?.avatar_url ?? null}
    />
  );
}
