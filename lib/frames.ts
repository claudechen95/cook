import { spawn } from "child_process";
import { mkdtemp, rm, writeFile } from "fs/promises";
import { tmpdir } from "os";
import path from "path";

// ffmpeg-static ships a binary that also runs on Vercel; locally FFMPEG_PATH can point at a system one.
function ffmpegPath(): string {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("ffmpeg-static") as string;
}

function run(args: string[]): Promise<{ out: Buffer; err: string }> {
  return new Promise((resolve, reject) => {
    const p = spawn(ffmpegPath(), args);
    const out: Buffer[] = [];
    let err = "";
    const timer = setTimeout(() => p.kill("SIGKILL"), 30_000);
    p.stdout.on("data", (c: Buffer) => out.push(c));
    p.stderr.on("data", (d: Buffer) => (err += d.toString()));
    p.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    p.on("close", () => {
      clearTimeout(timer);
      resolve({ out: Buffer.concat(out), err });
    });
  });
}

/** Evenly spaced JPEG frames (base64), same spacing and size as the browser used to produce. */
export async function grabFrames(video: Buffer, count = 8): Promise<string[]> {
  const dir = await mkdtemp(path.join(tmpdir(), "cook-"));
  const file = path.join(dir, "in.mp4");
  try {
    await writeFile(file, video);

    // ffmpeg has no separate probe binary here, so read the duration from its banner.
    const { err } = await run(["-hide_banner", "-i", file]);
    const m = err.match(/Duration:\s*(\d+):(\d+):([\d.]+)/);
    if (!m) throw new Error("Could not read the video.");
    const duration = Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    if (!duration) throw new Error("Could not determine video duration.");

    const times = Array.from({ length: count }, (_, i) => duration * (0.05 + (i / Math.max(count - 1, 1)) * 0.9));
    const frames = await Promise.all(
      times.map(async (t) => {
        const { out } = await run([
          "-v", "error", "-ss", t.toFixed(2), "-i", file, "-frames:v", "1",
          "-vf", "scale='min(720,iw)':-2", "-q:v", "5", "-f", "image2pipe", "-vcodec", "mjpeg", "-",
        ]);
        return out.toString("base64");
      })
    );
    const ok = frames.filter(Boolean);
    if (ok.length < count / 2) throw new Error("Could not extract frames from the video.");
    return ok;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
