import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Cook",
    short_name: "Cook",
    description: "Turn any Instagram cooking video into a recipe.",
    start_url: "/",
    // Android: lets the installed app appear in the share sheet. iOS ignores this.
    share_target: { action: "/", method: "GET", params: { url: "url", text: "text", title: "title" } },
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
