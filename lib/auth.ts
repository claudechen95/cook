// Shared-secret login. The secret lives in APP_TOKEN; browsers hold a hash of it in a cookie,
// scripts (the phone shortcut, Vercel cron) send it as a bearer token.
export const COOKIE = "recipes_auth";

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** The value stored in the login cookie. */
export const cookieValue = (token: string) => sha256(`recipes:${token}`);

export async function isTokenValid(token: string): Promise<boolean> {
  const secret = process.env.APP_TOKEN;
  return !!secret && sameText(await sha256(token), await sha256(secret));
}

export async function isAuthorized(cookie: string | undefined, authorization: string | null): Promise<boolean> {
  const secret = process.env.APP_TOKEN;
  if (!secret) return process.env.NODE_ENV !== "production"; // open in dev, closed if unset in prod
  if (cookie && sameText(cookie, await cookieValue(secret))) return true;
  const bearer = authorization?.match(/^Bearer (.+)$/)?.[1];
  if (!bearer) return false;
  if (await isTokenValid(bearer)) return true;
  const cron = process.env.CRON_SECRET;
  return !!cron && sameText(await sha256(bearer), await sha256(cron));
}
