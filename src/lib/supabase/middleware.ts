import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { SUPABASE_ANON_KEY, SUPABASE_URL, isSupabaseConfigured } from "./env";

/** Routes that are reachable without an authenticated session. */
// /api/cron is guarded by its own secret (src/lib/cron-secret.ts), not a login.
// /tv asks for its own password (src/app/tv/access.ts) and shows nothing before.
const PUBLIC_PATHS = ["/login", "/signup", "/auth", "/setup", "/api/cron", "/tv"];

function isPublic(pathname: string) {
  return PUBLIC_PATHS.some((p) => pathname === p || pathname.startsWith(p + "/"));
}

/**
 * Refreshes the Supabase auth session on every request and guards the app
 * routes. Unauthenticated users hitting a protected route are redirected to
 * /login; authenticated users hitting /login or /signup go to the dashboard.
 */
export async function updateSession(request: NextRequest) {
  // If Supabase isn't configured yet, let the app boot so the setup page shows.
  if (!isSupabaseConfigured()) {
    return NextResponse.next({ request });
  }

  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options)
        );
      },
    },
  });

  // Verify the JWT locally (ES256 signing key + cached JWKS) instead of a
  // network round trip to Supabase Auth on every request. getClaims() still
  // refreshes the session via the network when the token is about to expire.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims ?? null;

  const { pathname } = request.nextUrl;

  if (!user && !isPublic(pathname)) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.searchParams.set("redirectTo", pathname);
    return NextResponse.redirect(url);
  }

  if (user && (pathname === "/login" || pathname === "/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/dashboard";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return supabaseResponse;
}
