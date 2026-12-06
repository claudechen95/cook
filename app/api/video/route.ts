import { NextResponse } from "next/server";
import { playbackUrl } from "@/lib/videos";

export const maxDuration = 60;

// GET /api/video?url=<instagram post url> -> { url: <short-lived signed link> }
export async function GET(request: Request) {
  const url = new URL(request.url).searchParams.get("url") ?? "";
  const found = await playbackUrl(url);
  if ("error" in found) return NextResponse.json({ error: found.error }, { status: found.status });
  return NextResponse.json(found, { headers: { "Cache-Control": "no-store" } });
}
