import { createServerClient } from "@supabase/ssr";
import { type NextRequest, NextResponse } from "next/server";

// Routes reachable without a session.
const PUBLIC_PREFIXES = ["/login", "/signup", "/auth", "/invite"];

// Routes a signed-in but unverified user may still reach.
const UNVERIFIED_PREFIXES = ["/verify-email", "/auth", "/invite"];

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value } of cookiesToSet) {
            request.cookies.set(name, value);
          }
          supabaseResponse = NextResponse.next({ request });
          for (const { name, value, options } of cookiesToSet) {
            supabaseResponse.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  // IMPORTANT: Do not run code between createServerClient and getUser().
  // getUser() refreshes the session and keeps the auth cookies in sync.
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const { pathname } = request.nextUrl;
  const isPublic = PUBLIC_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );

  // Unauthenticated users may only reach public routes.
  if (!user && !isPublic) {
    const url = request.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    if (pathname !== "/") url.searchParams.set("redirect", pathname);
    return redirectWithCookies(url, supabaseResponse);
  }

  // getUser() already returned app_metadata, so the email gate costs no extra
  // round trip. Sign-out is a server action POSTed to the current page, and
  // /verify-email stays reachable here, so it keeps working while unverified.
  const verified = user?.app_metadata?.email_otp_verified === true;
  if (user && !verified) {
    const allowed = UNVERIFIED_PREFIXES.some(
      (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
    );
    if (!allowed) {
      // A redirect is useless to an API caller, so answer it directly. Carry the
      // refreshed cookies anyway, otherwise a rotated token would be lost.
      if (pathname.startsWith("/api/")) {
        const denied = NextResponse.json(
          { ok: false, error: "Email verification required." },
          { status: 403 },
        );
        for (const cookie of supabaseResponse.cookies.getAll()) denied.cookies.set(cookie);
        return denied;
      }
      const url = request.nextUrl.clone();
      url.pathname = "/verify-email";
      url.search = "";
      return redirectWithCookies(url, supabaseResponse);
    }
  }

  // Verified users have no reason to sit on the verify screen.
  if (verified && pathname === "/verify-email") {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return redirectWithCookies(url, supabaseResponse);
  }

  // Signed-in users should never see the auth screens.
  if (user && (pathname === "/login" || pathname === "/signup")) {
    const url = request.nextUrl.clone();
    url.pathname = "/";
    url.search = "";
    return redirectWithCookies(url, supabaseResponse);
  }

  return supabaseResponse;
}

// Carry the refreshed session cookies onto the redirect response so the browser
// and server stay in sync (otherwise the session can be dropped on redirect).
function redirectWithCookies(url: URL, base: NextResponse) {
  const response = NextResponse.redirect(url);
  for (const cookie of base.cookies.getAll()) {
    response.cookies.set(cookie);
  }
  return response;
}
