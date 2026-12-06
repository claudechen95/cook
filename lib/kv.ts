import { Redis } from "@upstash/redis";
import type { Recipe } from "./types";

const kv = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
  cache: "no-store",
});

export async function saveRecipe(recipe: Recipe): Promise<void> {
  await kv.set(`recipe:${recipe.id}`, recipe);
  // A retry of the same id should not add a second copy to the list.
  await kv.lrem("recipes", 0, recipe.id);
  await kv.lpush("recipes", recipe.id);
}

export async function getRecipes(): Promise<Recipe[]> {
  const ids = await kv.lrange<string>("recipes", 0, -1);
  if (!ids.length) return [];
  const recipes = await Promise.all(ids.map((id) => kv.get<Recipe>(`recipe:${id}`)));
  return recipes.filter((r): r is Recipe => r !== null);
}

export async function getRecipe(id: string): Promise<Recipe | null> {
  return kv.get<Recipe>(`recipe:${id}`);
}

export async function deleteRecipe(id: string): Promise<void> {
  await kv.del(`recipe:${id}`);
  await kv.lrem("recipes", 0, id);
}

// ── Background jobs: a shared link being turned into a recipe ─────────────────

export interface Job {
  id: string;
  url: string;
  status: "working" | "error";
  error?: string;
  startedAt: string;
  /** Tries started so far, counting the one in progress. */
  attempts: number;
  /** True when retrying can't help (a photo-only post, a bad link). */
  permanent?: boolean;
  /** When the app may pick a failed job up again. */
  nextRetryAt?: string;
}

export const MAX_ATTEMPTS = Number(process.env.JOB_MAX_ATTEMPTS) || 10;
const JOB_TTL = 60 * 60 * 24 * 3;

/** Claim the one failure notification for a job. False if it was already sent. */
export async function claimNotify(id: string): Promise<boolean> {
  return (await kv.set(`jobnotify:${id}`, "1", { nx: true, ex: JOB_TTL })) === "OK";
}

/** Claim a failed job for a retry. False if another request already took it. */
export async function claimJob(id: string): Promise<boolean> {
  return (await kv.set(`joblock:${id}`, "1", { nx: true, ex: 60 })) === "OK";
}

export async function putJob(job: Job): Promise<void> {
  await kv.set(`job:${job.id}`, job, { ex: JOB_TTL });
  await kv.sadd("jobs", job.id);
}

export async function listJobs(): Promise<Job[]> {
  const ids = await kv.smembers("jobs");
  if (!ids.length) return [];
  const jobs = await Promise.all(ids.map((id) => kv.get<Job>(`job:${id}`)));
  const live = jobs.filter((j): j is Job => j !== null).map((j) => ({ ...j, attempts: j.attempts ?? 1 }));
  const gone = ids.filter((id) => !live.some((j) => j.id === id));
  if (gone.length) await kv.srem("jobs", ...gone);
  // A job the server was killed in the middle of never reports back; don't let it spin forever.
  const STALE_MS = 6 * 60 * 1000;
  return live
    .map((j) =>
      j.status === "working" && Date.now() - Date.parse(j.startedAt) > STALE_MS
        ? { ...j, status: "error" as const, error: "Timed out." }
        : j
    )
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function deleteJob(id: string): Promise<void> {
  await kv.del(`job:${id}`);
  await kv.srem("jobs", id);
}
