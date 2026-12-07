import { after, NextResponse } from "next/server";
import { listJobs, putJob, type Job } from "@/lib/kv";
import { runJob } from "@/lib/job";
import { shortcode } from "@/lib/videos";
import { allowQueue, QUEUE_PER_DAY } from "@/lib/ratelimit";

// The job runs after the response is sent, and can take a minute or two.
export const maxDuration = 300;

// POST { url } -> { ok: true } straight away; the recipe appears in the list when it's ready.
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  // A share can wrap the link in other text ("Check this out https://..."); keep just the link.
  const url =
    typeof body.url === "string" ? body.url.match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s]+/)?.[0] : undefined;
  const code = url ? shortcode(url) : null;
  if (!url || !code) return NextResponse.json({ error: "Invalid Instagram URL" }, { status: 400 });

  if (!(await allowQueue())) {
    return NextResponse.json({ error: `Daily limit of ${QUEUE_PER_DAY} links reached. Try again tomorrow.` }, { status: 429 });
  }

  // The same post shared twice while it's still being worked on is one job.
  const existing = (await listJobs()).find((j) => !j.permanent && shortcode(j.url) === code);
  if (existing) return NextResponse.json({ ok: true, jobId: existing.id });

  const job: Job = { id: crypto.randomUUID(), url, status: "working", startedAt: new Date().toISOString(), attempts: 1 };
  await putJob(job);
  after(() => runJob(job));
  return NextResponse.json({ ok: true, jobId: job.id });
}
