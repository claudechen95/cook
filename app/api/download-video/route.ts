import { NextResponse } from "next/server";
import { playbackUrl } from "@/lib/videos";

// Downloading and storing a video can take a while.
export const maxDuration = 60;

// POST { url } -> { url: <signed link to the stored video> }
// The video goes to S3 rather than back through this response, which Vercel caps at ~4.5 MB.
export async function POST(request: Request) {
  const { url } = await request.json();

  if (!url || !url.includes("instagram.com")) {
    return NextResponse.json({ error: "Invalid Instagram URL" }, { status: 400 });
  }

  const found = await playbackUrl(url);
  if ("error" in found) return NextResponse.json({ error: found.error }, { status: found.status });
  return NextResponse.json(found, { headers: { "Cache-Control": "no-store" } });
}
