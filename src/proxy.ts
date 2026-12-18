import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { getUserRole } from "@/lib/admin/roles";
import {
  getPortalOrigin,
  isAllowedRequestOrigin,
  isServerToServerApiPath,
} from "@/lib/http/request-origin";
import type { Database } from "@/types/database";

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // /api: staff and client-portal routes answer only to pages on the
  // portal's own origin, so another site (even another *.whitewater.org one)
  // can't make a signed-in browser send a text or book a room. Each route
  // still checks the caller itself; webhooks from GHL/PandaDoc servers are
  // left alone. No Supabase call here: /api routes read the session themselves.
  if (pathname === "/api" || pathname.startsWith("/api/")) {
    if (
      !isServerToServerApiPath(pathname) &&
      !isAllowedRequestOrigin(request.headers.get("origin"), [
        getPortalOrigin(),
        request.nextUrl.origin,
      ])
    ) {
      return NextResponse.json(
        { error: "Cross-origin request blocked" },
        { status: 403 },
      );
    }
    return NextResponse.next();
  }

  let response = NextResponse.next({
    request,
  });

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );

          response = NextResponse.next({ request });

          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Staff = signed in with a portal role. Pages and actions check this too
  // (lib/admin/session.ts); the proxy just routes people to the right screen.
  const isStaff = user ? getUserRole(user) !== null : false;
  const isLoginPage = pathname === "/admin/login";
  const isAdminRoute = pathname === "/admin" || pathname.startsWith("/admin/");

  if (isAdminRoute && !isLoginPage && !user) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin/login";
    url.searchParams.set("next", pathname);
    return NextResponse.redirect(url);
  }

  // Signed in, but the account has no portal role (a public sign-up, or a
  // user added outside System → Users): explain on the login page.
  if (isAdminRoute && !isLoginPage && !isStaff) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin/login";
    url.search = "?error=no-access";
    return NextResponse.redirect(url);
  }

  if (isLoginPage && isStaff) {
    const url = request.nextUrl.clone();
    url.pathname = "/admin";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return response;
}

export const config = {
  matcher: ["/admin/:path*", "/api/:path*"],
};
