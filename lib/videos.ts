import { deleteVideo, hasVideo as isStored, playUrl, putVideo } from "./s3";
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

export async function downloadPost(url: string): Promise<DownloadResult> {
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
