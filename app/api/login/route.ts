import { NextResponse } from "next/server";
import { COOKIE, cookieValue, isTokenValid } from "@/lib/auth";
import { allowLogin } from "@/lib/ratelimit";

// POST { token } -> sets the login cookie. Guessing is limited per address.
export async function POST(request: Request) {
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (!(await allowLogin(ip))) {
    return NextResponse.json({ error: "Too many tries. Wait a few minutes." }, { status: 429 });
  }
  const body = await request.json().catch(() => ({}));
  const token = typeof body.token === "string" ? body.token : "";
  if (!(await isTokenValid(token))) {
    return NextResponse.json({ error: "Wrong token." }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, await cookieValue(token), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365,
  });
  return res;
}
