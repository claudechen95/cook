/** @type {import('next').NextConfig} */
const nextConfig = {
  // Self-contained server bundle, so the always-on service runs from its own
  // directory instead of this worktree. See scripts/serve-local.sh.
  output: "standalone",
  // ffmpeg-static must stay a real require so its binary path resolves, and the binary has to ship with the build.
  serverExternalPackages: ["ffmpeg-static"],
  outputFileTracingIncludes: { "/api/queue": ["./node_modules/ffmpeg-static/ffmpeg"] },
  turbopack: {
    // A stray package-lock.json in ~/workspace otherwise wins root inference.
    root: import.meta.dirname,
  },
};
export default nextConfig;
