import { NextResponse } from "next/server";
import { cacheVideo, downloadPost } from "@/lib/videos";

export async function POST(request: Request) {
  const { url } = await request.json();

  if (!url || !url.includes("instagram.com")) {
    return NextResponse.json({ error: "Invalid Instagram URL" }, { status: 400 });
  }

  const result = await downloadPost(url);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });

  // Keep a copy so the saved recipe can play the video back later.
  await cacheVideo(url, result.video);

  return new Response(result.video, {
    headers: {
      "Content-Type": "video/mp4",
      "Content-Length": String(result.video.length),
      "Cache-Control": "private, max-age=300",
    },
  });
}
