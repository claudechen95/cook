# Recipes

Turn an Instagram cooking video into a saved recipe.
Paste a post link (or share it from your phone), and a few minutes later the recipe appears in your list.

## How it works

1. You submit an Instagram post URL. The app queues a job and returns immediately.
2. The job downloads the video, picking the first item that actually has video (posts can be carousels mixing photos and video).
   It tries [yt-dlp](https://github.com/yt-dlp/yt-dlp) first, which only works where the binary exists, such as local development.
   On Vercel it falls back to a hosted downloader API.
3. [ffmpeg](https://github.com/eugeneware/ffmpeg-static) pulls evenly spaced frames out of the video.
4. The frames and the post caption go to Claude (vision), which returns structured recipe JSON: ingredients, steps, timings.
5. The recipe is saved to Redis. The video is kept in a private S3 bucket and played back through short-lived signed links.
6. A job that fails is retried automatically, with a wait between tries. When it finally gives up, a push notification is sent through [ntfy](https://ntfy.sh).

## Stack

- Next.js 16 (App Router), TypeScript, Tailwind CSS
- Anthropic SDK for recipe extraction
- Upstash Redis for recipes and job state
- AWS S3 for stored videos
- Installable to the iOS home screen as a standalone web app

## Project layout

| Path | What it does |
|---|---|
| `app/page.tsx` | The single-page UI: submit a link, watch jobs, browse recipes |
| `app/api/queue` | Accepts a link and starts a background job |
| `app/api/jobs` | Lists jobs in progress or failed, and restarts retryable ones |
| `app/api/recipes` | List, save and delete recipes |
| `app/api/video` | Serves a stored video |
| `lib/ytdlp.ts` | yt-dlp invocation: binary lookup, cookies, timeout, metadata probe |
| `lib/videos.ts` | Picks the video item from a post and downloads it |
| `lib/frames.ts` | Frame extraction with ffmpeg |
| `lib/recipe.ts` | The Claude call that turns frames and caption into a recipe |
| `lib/job.ts` | Job pipeline with retry handling |
| `lib/kv.ts` | Redis helpers |
| `lib/s3.ts` | S3 video storage |
| `lib/notify.ts` | Failure notifications |
| `scripts/` | Deploy and icon-generation helpers |

## Running it

Requirements: Node 20 or newer, and accounts for Anthropic, Upstash and AWS.
A yt-dlp binary is optional and only used locally.

```bash
npm install
cp .env.local.example .env.local   # then fill in the values
npm run dev                        # http://localhost:3000
```

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `ANTHROPIC_API_KEY` | yes | Recipe extraction |
| `UPSTASH_REDIS_REST_URL` | yes | Recipe and job storage |
| `UPSTASH_REDIS_REST_TOKEN` | yes | Recipe and job storage |
| `VIDEO_BUCKET` | for video storage | Private S3 bucket name |
| `AWS_REGION` | for video storage | Region of that bucket |
| `RAPIDAPI_KEY` | on Vercel | Key for the hosted downloader, used when yt-dlp is unavailable |
| `RAPIDAPI_HOST` | on Vercel | Host name of that downloader API |
| `YT_DLP_PATH` | no | yt-dlp location if it is not on `PATH` |
| `YT_DLP_COOKIES_FILE` | no | `cookies.txt` for private posts |
| `YT_DLP_COOKIES_BROWSER` | no | Read cookies from a browser profile, for example `chrome:Profile 1` |
| `FFMPEG_PATH` | no | Override the bundled ffmpeg |
| `JOB_MAX_ATTEMPTS` | no | How many tries a job gets before it is reported as failed |
| `APP_TOKEN` | yes in production | Shared secret. Every page and API route requires it, and the app refuses everything if it is unset |
| `CRON_SECRET` | on Vercel | Lets the daily Vercel cron call the jobs endpoint |
| `QUEUE_PER_DAY` | no | Links accepted per day across everyone, default 30 |
| `NTFY_TOPIC` | no | Enables failure notifications. Keep it private, the topic name is the only secret |
| `NTFY_SERVER` | no | Defaults to `https://ntfy.sh` |
| `APP_URL` | no | Link opened when a notification is tapped |

## Deployment

The app is deployed on Vercel.
`npm run deploy` pushes to GitHub, and Vercel builds from there.
Set the environment variables above in the Vercel project, including the downloader keys and AWS credentials.
A daily Vercel cron calls the jobs endpoint to pick up failed jobs for retry.

Instagram changes its internals often.
When running yt-dlp locally, keep it current, because a stale version fails with a misleading "login required" error even on public posts.

## Access control

Every page and API route sits behind a shared secret.
Browsers sign in once at `/login`, which sets a long-lived cookie.
Scripts, such as a phone shortcut, send the secret as `Authorization: Bearer <APP_TOKEN>`.
Sign-in attempts are limited per address, and new links are capped per day, so a leaked URL cannot run up the Claude or downloader bill.
When `APP_TOKEN` is unset the app is open in local development and closed in production.

## Status

Personal project, built for one household.
