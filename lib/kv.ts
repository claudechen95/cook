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
}

const JOB_TTL = 60 * 60 * 24 * 3;

export async function putJob(job: Job): Promise<void> {
  await kv.set(`job:${job.id}`, job, { ex: JOB_TTL });
  await kv.sadd("jobs", job.id);
}

export async function listJobs(): Promise<Job[]> {
  const ids = await kv.smembers("jobs");
  if (!ids.length) return [];
  const jobs = await Promise.all(ids.map((id) => kv.get<Job>(`job:${id}`)));
  const live = jobs.filter((j): j is Job => j !== null);
  const gone = ids.filter((id) => !live.some((j) => j.id === id));
  if (gone.length) await kv.srem("jobs", ...gone);
  // A job the server was killed in the middle of never reports back; don't let it spin forever.
  const STALE_MS = 6 * 60 * 1000;
  return live
    .map((j) =>
      j.status === "working" && Date.now() - Date.parse(j.startedAt) > STALE_MS
        ? { ...j, status: "error" as const, error: "Timed out - dismiss this and try sharing it again." }
        : j
    )
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

export async function deleteJob(id: string): Promise<void> {
  await kv.del(`job:${id}`);
  await kv.srem("jobs", id);
}
