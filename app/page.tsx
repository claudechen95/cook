"use client";

import { useState, useEffect, useRef } from "react";
import type { Recipe, Ingredient } from "@/lib/types";

// ── API helpers ───────────────────────────────────────────────────────────────

async function getVideoInfo(igUrl: string): Promise<{ title: string; description: string }> {
  const res = await fetch("/api/video-info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: igUrl }),
  });
  if (!res.ok) return { title: "", description: "" };
  return res.json();
}

async function downloadVideo(igUrl: string): Promise<string> {
  const res = await fetch("/api/download-video", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: igUrl }),
  });
  if (!res.ok) {
    const data = await res.json();
    throw new Error(data.error ?? "Failed to download video");
  }
  return (await res.json()).url;
}

async function uploadVideoFile(igUrl: string, file: File): Promise<void> {
  const res = await fetch("/api/video-upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url: igUrl }),
  });
  if (!res.ok) throw new Error("upload link failed");
  const { putUrl } = await res.json();
  const put = await fetch(putUrl, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: file });
  if (!put.ok) throw new Error("upload failed");
}

async function extractFrames(videoSrc: string, count = 8): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const video = document.createElement("video");
    video.muted = true;
    video.crossOrigin = "anonymous"; // S3 links are cross-origin; without this the canvas can't be read
    video.playsInline = true;
    video.preload = "auto";
    // Some browsers won't load or seek a video that isn't in the document.
    video.style.cssText = "position:fixed;width:1px;height:1px;opacity:0;pointer-events:none";
    document.body.appendChild(video);
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d")!;
    const frames: string[] = [];
    let idx = 0;
    let stall: ReturnType<typeof setTimeout>;

    const finish = (err?: Error) => {
      clearTimeout(stall);
      video.remove();
      video.removeAttribute("src");
      video.load();
      if (err) reject(err);
      else resolve(frames);
    };
    // Every step (metadata, each seek) must make progress, or we fail instead of hanging.
    const arm = () => {
      clearTimeout(stall);
      stall = setTimeout(
        () => finish(new Error("Video stalled while extracting frames. Keep this tab in the foreground and try again.")),
        15000
      );
    };
    const seekNext = () => {
      arm();
      const t = video.duration * (0.05 + (idx / Math.max(count - 1, 1)) * 0.9);
      // Seeking to the current time fires no "seeked" event.
      video.currentTime = Math.abs(t - video.currentTime) < 0.001 ? t + 0.01 : t;
    };
    video.addEventListener("error", () => finish(new Error("Video failed to load.")));
    video.addEventListener("loadedmetadata", () => {
      if (!video.duration || !isFinite(video.duration))
        return finish(new Error("Could not determine video duration."));
      canvas.width = Math.min(video.videoWidth, 720);
      canvas.height = Math.round((canvas.width * video.videoHeight) / video.videoWidth);
      seekNext();
    });
    video.addEventListener("seeked", () => {
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL("image/jpeg", 0.75).split(",")[1]);
      idx++;
      if (idx >= count) finish();
      else seekNext();
    });
    arm();
    video.src = videoSrc;
  });
}

// ── Lazy-loaded base64 image ──────────────────────────────────────────────────

function LazyFrame({ b64, alt, className }: { b64: string; alt: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      ([entry]) => { if (entry.isIntersecting) { setVisible(true); observer.disconnect(); } },
      { rootMargin: "200px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={className} style={{ aspectRatio: "16/9" }}>
      {visible && (
        <img
          src={`data:image/jpeg;base64,${b64}`}
          alt={alt}
          className="w-full h-full object-cover rounded-xl"
        />
      )}
    </div>
  );
}

// ── Recipe display components ─────────────────────────────────────────────────

function IngredientList({ ingredients }: { ingredients: Ingredient[] }) {
  return (
    <ul className="divide-y divide-gray-100">
      {ingredients.map((ing, i) => (
        <li key={i} className="flex items-baseline justify-between py-2.5 gap-3">
          <span className="text-sm">{ing.item}</span>
          {(ing.amount || ing.unit) && (
            <span className="text-sm text-gray-400 shrink-0">
              {[ing.amount, ing.unit].filter(Boolean).join(" ")}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function StepList({ steps, stepFrames }: { steps: string[]; stepFrames?: string[] }) {
  return (
    <ol className="space-y-6">
      {steps.map((step, i) => {
        const frame = stepFrames?.[i];
        return (
          <li key={i}>
            {frame && (
              <LazyFrame
                b64={frame}
                alt={`Step ${i + 1}`}
                className="w-full rounded-xl overflow-hidden mb-3"
              />
            )}
            <div className="flex gap-3">
              <span className="text-xs font-bold text-gray-400 mt-0.5 shrink-0 w-5 text-right">
                {i + 1}
              </span>
              <p className="text-sm leading-relaxed">{step}</p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function VideoPlayer({ igUrl }: { igUrl: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    fetch(`/api/video?url=${encodeURIComponent(igUrl)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => live && setSrc(d.url))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [igUrl]);

  if (failed)
    return <p className="text-sm text-gray-400">Couldn&apos;t load the video. Use Watch original.</p>;
  if (!src)
    return (
      <div className="flex items-center gap-2 text-sm text-gray-500">
        <span className="inline-block w-4 h-4 border-2 border-gray-300 border-t-black rounded-full animate-spin" />
        Loading video…
      </div>
    );
  return (
    <video
      src={src}
      controls
      playsInline
      preload="metadata"
      onError={() => setFailed(true)}
      className="w-full rounded-xl bg-black"
      style={{ maxHeight: "75vh" }}
    />
  );
}

function RecipeView({
  recipe,
  onBack,
  actionSlot,
}: {
  recipe: Recipe;
  onBack?: () => void;
  actionSlot?: React.ReactNode;
}) {
  const [tab, setTab] = useState<"ingredients" | "steps" | "video">("ingredients");

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="px-4 pt-4 pb-3 border-b border-gray-100">
        {onBack && (
          <button onClick={onBack} className="text-sm text-gray-400 mb-2 flex items-center gap-1">
            ← Back
          </button>
        )}
        <h2 className="text-lg font-bold leading-snug">{recipe.title}</h2>
        <p className="text-xs text-gray-400 mt-0.5">
          {recipe.ingredients.length} ingredients · {recipe.steps.length} steps · {recipe.savedAt}
        </p>
      </div>

      {/* Tabs */}
      <div className="flex border-b border-gray-100">
        {(recipe.igUrl ? (["ingredients", "steps", "video"] as const) : (["ingredients", "steps"] as const)).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-1 py-2.5 text-sm font-medium capitalize transition-colors ${
              tab === t ? "text-black border-b-2 border-black" : "text-gray-400"
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {tab === "ingredients" ? (
          <IngredientList ingredients={recipe.ingredients} />
        ) : tab === "steps" ? (
          <StepList steps={recipe.steps} stepFrames={recipe.stepFrames} />
        ) : (
          <VideoPlayer igUrl={recipe.igUrl} />
        )}
        {recipe.notes && (
          <div className="mt-4 bg-amber-50 border border-amber-100 rounded-xl px-4 py-3 text-sm text-amber-800">
            <span className="font-medium">Notes: </span>
            {recipe.notes}
          </div>
        )}
      </div>

      {(recipe.igUrl || actionSlot) && (
        <div className="px-4 pb-6 pt-3 border-t border-gray-100 space-y-3">
          {recipe.igUrl && (
            <a
              href={recipe.igUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="block w-full bg-black text-white py-3 rounded-xl text-sm font-semibold text-center"
            >
              Watch original
            </a>
          )}
          {actionSlot}
        </div>
      )}
    </div>
  );
}

// ── Extract screen ────────────────────────────────────────────────────────────

type Phase = "idle" | "fetching" | "extracting" | "analyzing" | "done" | "error";

const PHASE_MESSAGES: Record<Phase, string> = {
  idle: "",
  fetching: "Fetching caption & downloading…",
  extracting: "Extracting frames…",
  analyzing: "Analyzing with Claude…",
  done: "",
  error: "",
};

function ExtractScreen() {
  const [url, setUrl] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [phase, setPhase] = useState<Phase>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const [saveState, setSaveState] = useState<"saving" | "saved" | "error">("saving");
  const saveGen = useRef(0);

  const busy = phase === "fetching" || phase === "extracting" || phase === "analyzing";

  function persistRecipe(recipeToSave: Recipe) {
    const gen = ++saveGen.current;
    setSaveState("saving");
    void (async () => {
      try {
        const res = await fetch("/api/recipes", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ recipe: recipeToSave }),
        });
        if (saveGen.current !== gen) return;
        setSaveState(res.ok ? "saved" : "error");
      } catch {
        if (saveGen.current !== gen) return;
        setSaveState("error");
      }
    })();
  }

  async function runExtract(target: string, picked: File | null) {
    // Drop any in-flight save status from a previous extract.
    saveGen.current += 1;
    setPhase("fetching");
    setErrorMsg("");
    setRecipe(null);
    setSaveState("saving");

    try {
      // A picked file replaces the download, which only works while the Mac is on.
      const [info, blobUrl] = picked
        ? [{ title: "", description: "" }, URL.createObjectURL(picked)]
        : await Promise.all([getVideoInfo(target), downloadVideo(target)]);
      setPhase("extracting");
      const frames = await extractFrames(blobUrl);
      URL.revokeObjectURL(blobUrl);

      setPhase("analyzing");
      const res = await fetch("/api/extract-recipe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ frames, caption: info.description, igUrl: target }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Failed to extract recipe");

      if (picked) await uploadVideoFile(target, picked).catch(() => {});
      setRecipe(data.recipe);
      setPhase("done");
      persistRecipe(data.recipe);
    } catch (err) {
      setPhase("error");
      setErrorMsg(err instanceof Error ? err.message : "Something went wrong.");
    }
  }

  function handleExtract(e: React.FormEvent) {
    e.preventDefault();
    void runExtract(url, file);
  }

  // Opened from a share (Shortcut, share sheet, native app): /?url=<link> starts straight away.
  const shared = useRef(false);
  useEffect(() => {
    if (shared.current) return;
    const q = new URLSearchParams(window.location.search);
    const link = [q.get("url"), q.get("text"), q.get("title")]
      .join(" ")
      .match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s]+/)?.[0];
    if (!link) return;
    shared.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    setUrl(link);
    void runExtract(link, null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (recipe) {
    return (
      <RecipeView
        recipe={recipe}
        onBack={() => { setRecipe(null); setPhase("idle"); }}
        actionSlot={
          saveState === "saved" ? (
            <p className="text-center text-sm text-green-600 font-medium py-2">Saved to your recipes</p>
          ) : saveState === "error" ? (
            <div className="space-y-2">
              <p className="text-center text-sm text-red-600">Couldn&apos;t save this recipe.</p>
              <button
                onClick={() => persistRecipe(recipe)}
                className="w-full border border-gray-300 py-3 rounded-xl text-sm font-semibold"
              >
                Try again
              </button>
            </div>
          ) : (
            <p className="text-center text-sm text-gray-400 py-2">Saving…</p>
          )
        }
      />
    );
  }

  return (
    <div className="flex flex-col items-center justify-center h-full px-6 gap-6">
      <div className="text-center">
        <h1 className="text-2xl font-bold">Cook</h1>
        <p className="text-gray-500 text-sm mt-1">Turn any Instagram cooking video into a recipe.</p>
      </div>

      <form onSubmit={handleExtract} className="w-full space-y-3">
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.instagram.com/reel/..."
          className="w-full border border-gray-300 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-black"
          disabled={busy}
          required
        />
        <label className="block text-xs text-gray-500">
          {file ? `Using file: ${file.name}` : "Mac off or download failing? Pick the saved video instead:"}
          <input
            type="file"
            accept="video/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            disabled={busy}
            className="mt-1 block w-full text-xs"
          />
        </label>
        <button
          type="submit"
          disabled={busy}
          className="w-full bg-black text-white py-3 rounded-xl text-sm font-semibold disabled:opacity-40"
        >
          {busy ? PHASE_MESSAGES[phase] : "Extract Recipe"}
        </button>
      </form>

      {busy && (
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <span className="inline-block w-4 h-4 border-2 border-gray-300 border-t-black rounded-full animate-spin" />
          {PHASE_MESSAGES[phase]}
        </div>
      )}

      {phase === "error" && (
        <div className="w-full text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl px-4 py-3">
          {errorMsg}
        </div>
      )}
    </div>
  );
}

// ── Saved Recipes screen ──────────────────────────────────────────────────────

function RecipesScreen() {
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewing, setViewing] = useState<Recipe | null>(null);

  useEffect(() => {
    fetch("/api/recipes")
      .then((r) => r.json())
      .then((d) => setRecipes(d.recipes ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  async function handleDelete(id: string) {
    await fetch(`/api/recipes/${id}`, { method: "DELETE" });
    setRecipes((prev) => prev.filter((r) => r.id !== id));
    if (viewing?.id === id) setViewing(null);
  }

  if (viewing) {
    return (
      <RecipeView
        recipe={viewing}
        onBack={() => setViewing(null)}
        actionSlot={
          <button
            onClick={() => handleDelete(viewing.id)}
            className="w-full text-sm text-red-500 py-1"
          >
            Delete
          </button>
        }
      />
    );
  }

  if (loading) {
    return (
      <div className="overflow-y-auto h-full">
        <div className="px-4 pt-5 pb-2">
          <div className="h-7 w-32 bg-gray-100 rounded-lg animate-pulse" />
        </div>
        <ul className="divide-y divide-gray-100 px-4">
          {[1, 2, 3].map((i) => (
            <li key={i} className="flex items-center gap-3 py-3">
              <div className="w-16 h-16 rounded-xl bg-gray-100 shrink-0 animate-pulse" />
              <div className="flex-1 space-y-2">
                <div className="h-4 bg-gray-100 rounded animate-pulse w-3/4" />
                <div className="h-3 bg-gray-100 rounded animate-pulse w-1/2" />
              </div>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  if (recipes.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center h-full text-center px-6 gap-2">
        <p className="text-gray-400 text-sm">No saved recipes yet.</p>
        <p className="text-gray-300 text-xs">Extract one and it saves here.</p>
      </div>
    );
  }

  return (
    <div className="overflow-y-auto h-full">
      <div className="px-4 pt-5 pb-2">
        <h2 className="text-xl font-bold">My Recipes</h2>
      </div>
      <ul className="divide-y divide-gray-100 px-4">
        {recipes.map((r) => {
          const thumb = r.stepFrames?.[0];
          return (
            <li key={r.id}>
              <button
                onClick={() => setViewing(r)}
                className="w-full flex items-center gap-3 py-3 text-left"
              >
                {thumb ? (
                  <img
                    src={`data:image/jpeg;base64,${thumb}`}
                    alt=""
                    className="w-16 h-16 rounded-xl object-cover shrink-0"
                  />
                ) : (
                  <div className="w-16 h-16 rounded-xl bg-gray-100 shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium leading-snug">{r.title}</p>
                  <p className="text-xs text-gray-400 mt-0.5">
                    {r.ingredients.length} ingredients · {r.steps.length} steps · {r.savedAt}
                  </p>
                </div>
                <span className="text-gray-300 shrink-0">›</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ── Root ──────────────────────────────────────────────────────────────────────

type Tab = "extract" | "recipes";

export default function Home() {
  const [tab, setTab] = useState<Tab>("extract");

  return (
    <div className="max-w-lg mx-auto">
      {/* Screen — full viewport minus nav height (56px) */}
      <div className="h-[100dvh] pb-14 overflow-hidden">
        {tab === "extract" ? <ExtractScreen /> : <RecipesScreen />}
      </div>

      {/* Bottom nav — fixed to viewport bottom */}
      <nav className="fixed bottom-0 inset-x-0 max-w-lg mx-auto flex border-t border-gray-200 bg-white" style={{paddingBottom: "env(safe-area-inset-bottom)"}}>
        {(["extract", "recipes"] as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`flex-1 flex flex-col items-center gap-0.5 py-3 text-[11px] font-medium transition-colors ${
              tab === t ? "text-black" : "text-gray-400"
            }`}
          >
            <span className="text-lg leading-none">{t === "extract" ? "✦" : "≡"}</span>
            <span className="capitalize">{t === "extract" ? "Extract" : "Recipes"}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}
