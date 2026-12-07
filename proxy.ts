import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, isAuthorized } from "@/lib/auth";

// Everything except the login page, its API, and the files a phone needs to install the app.
export async function proxy(request: NextRequest) {
  const ok = await isAuthorized(request.cookies.get(COOKIE)?.value, request.headers.get("authorization"));
  if (ok) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const login = new URL("/login", request.url);
  // Keep a shared link (/?url=...) through the login.
  login.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ["/((?!login|api/login|_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|manifest.webmanifest).*)"],
};
