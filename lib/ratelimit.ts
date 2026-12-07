import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

const redis = new Redis({
  url: process.env.UPSTASH_REDIS_REST_URL!,
  token: process.env.UPSTASH_REDIS_REST_TOKEN!,
});

/** Links added per day, across everyone. Each one costs a Claude call and a download. */
export const QUEUE_PER_DAY = Number(process.env.QUEUE_PER_DAY) || 30;

const queueLimit = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(QUEUE_PER_DAY, "1 d"), prefix: "rl:queue" });
const loginLimit = new Ratelimit({ redis, limiter: Ratelimit.slidingWindow(10, "15 m"), prefix: "rl:login" });

export const allowQueue = async () => (await queueLimit.limit("all")).success;
export const allowLogin = async (ip: string) => (await loginLimit.limit(ip)).success;
