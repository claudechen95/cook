import { NextResponse } from "next/server";
import { uploadUrl } from "@/lib/s3";
import { shortcode } from "@/lib/videos";

// POST { url } -> { putUrl }: where the browser sends a video file it picked itself.
export async function POST(request: Request) {
  const { url } = await request.json();
  const code = typeof url === "string" ? shortcode(url) : null;
  if (!code) return NextResponse.json({ error: "Invalid Instagram URL" }, { status: 400 });
  return NextResponse.json({ putUrl: await uploadUrl(code) });
}
