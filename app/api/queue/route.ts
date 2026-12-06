import { after, NextResponse } from "next/server";
import { deleteJob, listJobs, putJob, saveRecipe, type Job } from "@/lib/kv";
import { grabFrames } from "@/lib/frames";
import { buildRecipe } from "@/lib/recipe";
import { shortcode, videoBytes } from "@/lib/videos";
import { probePost } from "@/lib/ytdlp";

// The job runs after the response is sent, and can take a minute or two.
export const maxDuration = 300;

// The caption is the best source for amounts. Only yt-dlp (the Mac) can read it; elsewhere it's skipped.
async function captionFor(url: string): Promise<string | undefined> {
  try {
    const probe = await probePost(url);
    if (probe.code !== 0) return undefined;
    return JSON.parse(probe.stdout.toString()).description || undefined;
  } catch {
    return undefined;
  }
}

async function runJob(job: Job) {
  try {
    const got = await videoBytes(job.url);
    if ("error" in got) throw new Error(got.error);
    const frames = await grabFrames(got.video);
    const caption = await captionFor(job.url);
    const recipe = await buildRecipe({ frames, caption, igUrl: job.url });
    await saveRecipe(recipe);
    await deleteJob(job.id);
  } catch (err) {
    console.error("Job failed:", err);
    const error = err instanceof Error ? err.message : "Something went wrong.";
    await putJob({ ...job, status: "error", error });
  }
}

// POST { url } -> { ok: true } straight away; the recipe appears in the list when it's ready.
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  // A share can wrap the link in other text ("Check this out https://..."); keep just the link.
  const url = typeof body.url === "string" ? body.url.match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s]+/)?.[0] : undefined;
  const code = url ? shortcode(url) : null;
  if (!code) return NextResponse.json({ error: "Invalid Instagram URL" }, { status: 400 });

  // The same post shared twice while it's still working is one job.
  const running = (await listJobs()).find((j) => j.status === "working" && shortcode(j.url) === code);
  if (running) return NextResponse.json({ ok: true, jobId: running.id });

  const job: Job = { id: crypto.randomUUID(), url: url!, status: "working", startedAt: new Date().toISOString() };
  await putJob(job);
  after(() => runJob(job));
  return NextResponse.json({ ok: true, jobId: job.id });
}
