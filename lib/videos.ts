import { deleteVideo, getVideo, hasVideo as isStored, playUrl, putVideo } from "./s3";
import { cookieArgs, friendlyError, probePost, runYtDlp, spawnErrorMessage } from "@/lib/ytdlp";

// Pre-merged mp4, sorted to prefer h264/aac so the <video> element can decode it
// in every browser. No post-processor runs, which matters because we stream to stdout.
const FORMAT_ARGS = ["-f", "b[ext=mp4]/b", "-S", "vcodec:h264,acodec:aac"];

function hasVideo(entry: unknown): boolean {
  if (!entry || typeof entry !== "object") return false;
  const formats = (entry as { formats?: { vcodec?: string }[] }).formats ?? [];
  return formats.some((f) => f.vcodec && f.vcodec !== "none");
}

/**
 * Carousel posts come back as a playlist mixing video and photo children, so the
 * video isn't necessarily first. Returns the 1-based playlist index to download,
 * a null index for a plain single-video post, or null when there's no video.
 */
function pickVideoItem(meta: { _type?: string; entries?: unknown[] }): { index: number | null } | null {
  const entries = meta._type === "playlist" ? meta.entries : null;

  if (!entries) return hasVideo(meta) ? { index: null } : null;

  const found = entries.findIndex(hasVideo);
  return found === -1 ? null : { index: found + 1 };
}


/** The post's shortcode, which names its cached video. Null if it isn't a post URL. */
export function shortcode(url: string): string | null {
  const m = url.match(/instagram\.com\/(?:[^/]+\/)?(?:p|reels?|tv)\/([\w-]+)/);
  return m ? m[1] : null;
}

export type DownloadResult =
  | { ok: true; video: Buffer<ArrayBuffer> }
  | { ok: false; error: string; status: number };

async function downloadViaYtDlp(url: string): Promise<DownloadResult> {
  try {
    // Pass 1: metadata, to find which item in the post actually holds the video.
    const probe = await probePost(url);

    if (probe.code !== 0 || probe.stdout.length === 0) {
      return { ok: false, error: friendlyError(probe.stderr), status: 422 };
    }

    const target = pickVideoItem(JSON.parse(probe.stdout.toString()));

    if (!target) {
      return { ok: false, error: "That post has no video - it looks like photos only.", status: 422 };
    }

    // Pass 2: stream the chosen item.
    const selection = target.index === null ? ["--no-playlist"] : ["-I", String(target.index)];

    const dl = await runYtDlp([
      ...cookieArgs(),
      ...selection,
      ...FORMAT_ARGS,
      "--no-warnings",
      "--no-progress",
      "-o",
      "-",
      url,
    ]);

    if (dl.code !== 0 || dl.stdout.length === 0) {
      return { ok: false, error: friendlyError(dl.stderr), status: 422 };
    }

    return { ok: true, video: dl.stdout };
  } catch (err) {
    return { ok: false, error: spawnErrorMessage(err), status: 500 };
  }
}

/** Hosted downloader, for when yt-dlp can't run (Vercel) or Instagram refuses it. */
async function downloadViaApi(url: string): Promise<DownloadResult> {
  const { RAPIDAPI_KEY, RAPIDAPI_HOST } = process.env;
  if (!RAPIDAPI_KEY || !RAPIDAPI_HOST) return { ok: false, error: "No downloader configured.", status: 500 };
  try {
    const res = await fetch(`https://${RAPIDAPI_HOST}/fetch?url=${encodeURIComponent(url)}`, {
      headers: { "x-rapidapi-host": RAPIDAPI_HOST, "x-rapidapi-key": RAPIDAPI_KEY },
      signal: AbortSignal.timeout(30_000),
    });
    const data = await res.json();
    if (!res.ok || data.ok === false) {
      return { ok: false, error: "Couldn't fetch that post. It may be private.", status: 422 };
    }
    const link = findVideoLink(data);
    if (!link) return { ok: false, error: "That post has no video - it looks like photos only.", status: 422 };

    const file = await fetch(link, { signal: AbortSignal.timeout(45_000) });
    if (!file.ok) return { ok: false, error: "Couldn't download the video.", status: 422 };
    const video = Buffer.from(await file.arrayBuffer());
    return video.length ? { ok: true, video } : { ok: false, error: "Couldn't download the video.", status: 422 };
  } catch (err) {
    console.error("Downloader API failed:", err);
    return { ok: false, error: "Couldn't download the video.", status: 502 };
  }
}

/** The first video's direct link, whether the response is one item or a carousel. */
function findVideoLink(node: unknown): string | null {
  if (!node || typeof node !== "object") return null;
  const o = node as Record<string, unknown>;
  if (o.type === "video" && typeof o.download_url === "string") return o.download_url;
  for (const child of Object.values(o)) {
    const found = Array.isArray(child) ? child.map(findVideoLink).find(Boolean) : findVideoLink(child);
    if (found) return found;
  }
  return null;
}

/** yt-dlp first (free, runs on the Mac); the hosted API when that can't. */
export async function downloadPost(url: string): Promise<DownloadResult> {
  const local = await downloadViaYtDlp(url);
  if (local.ok) return local;
  const hosted = await downloadViaApi(url);
  return hosted.ok ? hosted : local;
}

/** Keep a copy for playback. Best effort: a storage hiccup must not fail an extraction. */
export async function cacheVideo(url: string, video: Buffer): Promise<void> {
  const code = shortcode(url);
  if (!code) return;
  try {
    await putVideo(code, video);
  } catch (err) {
    console.error("Video store failed:", err);
  }
}

export async function removeCachedVideo(url: string): Promise<void> {
  const code = shortcode(url);
  if (code) await deleteVideo(code).catch(() => {});
}

const inflight = new Map<string, Promise<DownloadResult>>();

/**
 * Signed playback link for a post's video. If it was never stored (an older recipe),
 * download it now - only possible where yt-dlp runs, i.e. on the Mac.
 */
export async function playbackUrl(url: string): Promise<{ url: string } | { error: string; status: number }> {
  const code = shortcode(url);
  if (!code) return { error: "Invalid Instagram URL", status: 400 };
  if (await isStored(code)) return { url: await playUrl(code) };

  let job = inflight.get(code);
  if (!job) {
    job = downloadPost(url).then(async (r) => {
      if (r.ok) await putVideo(code, r.video);
      return r;
    });
    inflight.set(code, job);
    job.finally(() => inflight.delete(code));
  }
  const r = await job;
  if (!r.ok) return { error: r.error, status: r.status };
  return { url: await playUrl(code) };
}

/** The video's bytes, from storage if we have it, else downloaded now (and stored). */
export async function videoBytes(url: string): Promise<{ video: Buffer } | { error: string; status: number }> {
  const code = shortcode(url);
  if (!code) return { error: "Invalid Instagram URL", status: 400 };
  const stored = await getVideo(code);
  if (stored) return { video: stored };
  const r = await downloadPost(url);
  if (!r.ok) return { error: r.error, status: r.status };
  await cacheVideo(url, r.video);
  return { video: r.video };
}
