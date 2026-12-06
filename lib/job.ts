import { deleteJob, MAX_ATTEMPTS, putJob, saveRecipe, type Job } from "./kv";
import { grabFrames } from "./frames";
import { buildRecipe } from "./recipe";
import { notifyFailure } from "./notify";
import { videoBytes } from "./videos";
import { probePost } from "./ytdlp";

class PermanentError extends Error {}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

async function pipeline(url: string): Promise<void> {
  const got = await videoBytes(url);
  if ("error" in got) {
    // Retrying a post with no video, or a bad link, can never help.
    if (/photos only|Invalid Instagram/i.test(got.error)) throw new PermanentError(got.error);
    throw new Error(got.error);
  }
  const frames = await grabFrames(got.video);
  const caption = await captionFor(url);
  await saveRecipe(await buildRecipe({ frames, caption, igUrl: url }));
}

/**
 * Run a job. `start.attempts` already counts this try. A few quick retries happen here;
 * anything that still fails is left for the app to pick up later (see pickUpRetries).
 */
export async function runJob(start: Job): Promise<void> {
  let job = start;
  const t0 = Date.now();
  for (;;) {
    try {
      await pipeline(job.url);
      await deleteJob(job.id);
      return;
    } catch (err) {
      console.error(`Job ${job.id} attempt ${job.attempts} failed:`, err);
      const permanent = err instanceof PermanentError;
      const quickRetry =
        !permanent && job.attempts < MAX_ATTEMPTS && job.attempts - start.attempts < 2 && Date.now() - t0 < 150_000;
      if (quickRetry) {
        await sleep(5000 * (job.attempts - start.attempts + 1));
        job = { ...job, attempts: job.attempts + 1 };
        await putJob({ ...job, status: "working" });
        continue;
      }
      const failed: Job = {
        ...job,
        status: "error",
        error: err instanceof Error ? err.message : "Something went wrong.",
        permanent,
        // Wait longer after each failed try, up to 10 minutes.
        nextRetryAt: new Date(Date.now() + Math.min(30 * job.attempts, 600) * 1000).toISOString(),
      };
      await putJob(failed);
      if (permanent || failed.attempts >= MAX_ATTEMPTS) await notifyFailure(failed);
      return;
    }
  }
}
