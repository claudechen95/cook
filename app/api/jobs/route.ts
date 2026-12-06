import { after, NextResponse } from "next/server";
import { claimJob, listJobs, MAX_ATTEMPTS, putJob } from "@/lib/kv";
import { runJob } from "@/lib/job";
import { notifyFailure } from "@/lib/notify";

export const maxDuration = 300;

// GET -> the jobs in progress or failed. Also where failed jobs get picked up again:
// anything retryable whose wait has passed is started over, up to MAX_ATTEMPTS tries.
export async function GET() {
  try {
    const jobs = await listJobs();
    const now = Date.now();
    const out = [];
    for (const j of jobs) {
      const failed = j.status === "error";
      const retryable = failed && !j.permanent && j.attempts < MAX_ATTEMPTS;
      // A job killed on its last try never reports in, so catch the final failure here too.
      if (failed && !retryable) after(() => notifyFailure(j));
      const due = retryable && (!j.nextRetryAt || now >= Date.parse(j.nextRetryAt));
      if (due) {
        if (await claimJob(j.id)) {
          const next = { ...j, status: "working" as const, attempts: j.attempts + 1, startedAt: new Date().toISOString() };
          await putJob(next);
          after(() => runJob(next));
          out.push({ ...next, retrying: false });
          continue;
        }
      }
      out.push({ ...j, retrying: retryable });
    }
    return NextResponse.json({ jobs: out, max: MAX_ATTEMPTS }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ jobs: [] });
  }
}
