import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { isLocalMode } from "../local-mode";

const SESSION_MAX_AGE_S = 6 * 60 * 60; // 6 hours

function isPublicPath(pathname: string): boolean {
  return (
    pathname.startsWith("/auth") ||
    pathname.startsWith("/waitlist") ||
    pathname.startsWith("/api/waitlist") ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/api/webhooks/") ||
    pathname.startsWith("/api/health") ||
    pathname.startsWith("/api/invite") ||
    pathname.startsWith("/api/enterprise-inquiry") ||
    pathname.startsWith("/api/hospital-signup") ||
    pathname.startsWith("/hospital-onboarding") ||
    pathname.startsWith("/api/hospital-onboarding") ||
    // Phone-as-dictaphone: page + APIs authenticate via signed pairing token
    pathname.startsWith("/remote-dictation") ||
    pathname.startsWith("/api/remote-dictation") ||
    pathname.startsWith("/api/transcribe/") ||
    pathname.startsWith("/hospital-signup") ||
    pathname.startsWith("/hospital-trial") ||
    pathname.startsWith("/invite") ||
    pathname.startsWith("/legal") ||
    pathname.startsWith("/guide") ||
    pathname.startsWith("/hospitals") ||
    // Evaluación ciega: los radiólogos entran con un enlace secreto, sin cuenta.
    pathname.startsWith("/evaluacion/") ||
    pathname.startsWith("/api/evaluacion/") ||
    // Enlaces de descarga de la versión local, y el modelo ajustado que
    // pide la app instalada con su licencia (sin cuenta en ambos casos).
    pathname.startsWith("/descarga/") ||
    pathname.startsWith("/api/descarga/") ||
    pathname.startsWith("/api/local/ajuste/") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/sitemap.xml" ||
    pathname === "/robots.txt" ||
    pathname === "/icon" ||
    pathname === "/apple-icon" ||
    pathname === "/icon-192" ||
    pathname === "/icon-512" ||
    pathname === "/"
  );
}

/**
 * What an unauthenticated request gets: a page goes to the login screen, an
 * API call gets a 401. Redirecting API calls made fetch() follow through to
 * the login page and hand its HTML back with a 200, so an expired session
 * surfaced as a JSON parse error instead of "please sign in again".
 */
function unauthenticated(request: NextRequest): NextResponse {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/auth/login";
  return NextResponse.redirect(url);
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  // Local mode: one machine, one user, no session to refresh and nobody to
  // redirect to a login page. The guard in local-mode.ts is what keeps this
  // from ever being reachable on a deployed instance.
  if (isLocalMode()) return supabaseResponse;

  // Anonymous fast-path: with no Supabase auth cookie there is no session to
  // refresh, so skip the auth network roundtrip entirely. This is the common
  // case for the public landing/pricing pages and makes them load faster.
  const hasAuthCookie = request.cookies
    .getAll()
    .some((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"));
  if (!hasAuthCookie) {
    if (isPublicPath(request.nextUrl.pathname)) {
      return supabaseResponse;
    }
    return unauthenticated(request);
  }

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, {
              ...options,
              maxAge: SESSION_MAX_AGE_S,
              sameSite: "lax",
              secure: process.env.NODE_ENV === "production",
              path: "/",
            })
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const isPublic = isPublicPath(request.nextUrl.pathname);

  if (!user && !isPublic) {
    return unauthenticated(request);
  }

  return supabaseResponse;
}
