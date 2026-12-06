import { claimNotify } from "./kv";
import type { Job } from "./kv";

/**
 * Tell the phone a recipe could not be added. Only called once a job has failed for good.
 * ntfy topics are unguessable names, so keep NTFY_TOPIC private. Without it, this does nothing.
 */
export async function notifyFailure(job: Job): Promise<void> {
  const topic = process.env.NTFY_TOPIC;
  if (!topic) return;
  if (!(await claimNotify(job.id))) return; // already sent for this job
  const server = process.env.NTFY_SERVER || "https://ntfy.sh";
  const why = job.permanent ? "" : ` after ${job.attempts} tries`;
  try {
    await fetch(`${server}/${topic}`, {
      method: "POST",
      headers: {
        Title: "Cook: couldn't add a recipe",
        Priority: "high",
        Tags: "warning",
        ...(process.env.APP_URL ? { Click: process.env.APP_URL } : {}),
      },
      body: `Failed${why}: ${job.error ?? "unknown error"}\n${job.url}`,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (err) {
    console.error("Notification failed:", err);
  }
}
