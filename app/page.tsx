"use client";

import { useState, useEffect, useRef } from "react";
import type { Recipe, Ingredient } from "@/lib/types";

// ── API helpers ───────────────────────────────────────────────────────────────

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

// Pull the first Instagram post link out of whatever was pasted or shared.
function findPostLink(text: string): string | null {
  return text.match(/https?:\/\/(?:www\.)?instagram\.com\/[^\s]+/)?.[0] ?? null;
}

function ExtractScreen({ onQueued }: { onQueued: () => void }) {
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  // The server does the work in the background, so this returns right away.
  async function queue(link: string) {
    setBusy(true);
    setErrorMsg("");
    try {
      const res = await fetch("/api/queue", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: link }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Couldn't add that link.");
      setUrl("");
      onQueued();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    void queue(findPostLink(url) ?? url);
  }

  // Opened from a share (Shortcut, share sheet): /?url=<link> adds it straight away.
  const shared = useRef(false);
  useEffect(() => {
    if (shared.current) return;
    const q = new URLSearchParams(window.location.search);
    const link = findPostLink([q.get("url"), q.get("text"), q.get("title")].join(" "));
    if (!link) return;
    shared.current = true;
    window.history.replaceState(null, "", window.location.pathname);
    void queue(link);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="flex flex-col items-center justify-center h-full px-6 gap-6">
      <div className="text-center">
        <h1 className="text-2xl font-bold">Cook</h1>
        <p className="text-gray-500 text-sm mt-1">Turn any Instagram cooking video into a recipe.</p>
      </div>

      <form onSubmit={handleSubmit} className="w-full space-y-3">
        <input
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.instagram.com/reel/..."
          className="w-full border border-gray-300 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-black"
          disabled={busy}
          required
        />
        <button
          type="submit"
          disabled={busy}
          className="w-full bg-black text-white py-3 rounded-xl text-sm font-semibold disabled:opacity-40"
        >
          {busy ? "Adding…" : "Add Recipe"}
        </button>
      </form>

      {errorMsg && (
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
  const [jobs, setJobs] = useState<
    { id: string; url: string; status: "working" | "error"; error?: string; attempts: number; retrying?: boolean }[]
  >([]);
  const [maxTries, setMaxTries] = useState(10);

  async function load() {
    try {
      const [r, j] = await Promise.all([
        fetch("/api/recipes", { cache: "no-store" }).then((x) => x.json()),
        fetch("/api/jobs", { cache: "no-store" }).then((x) => x.json()),
      ]);
      setRecipes(r.recipes ?? []);
      setJobs(j.jobs ?? []);
      if (j.max) setMaxTries(j.max);
    } catch {}
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  // Recipes shared from another app finish in the background; check back while any are working.
  const working = jobs.some((j) => j.status === "working" || j.retrying);
  useEffect(() => {
    if (!working) return;
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [working]);

  async function dismissJob(id: string) {
    setJobs((prev) => prev.filter((j) => j.id !== id));
    await fetch(`/api/jobs/${id}`, { method: "DELETE" });
  }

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

  if (recipes.length === 0 && jobs.length === 0) {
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
      {jobs.length > 0 && (
        <ul className="px-4 pb-2 space-y-2">
          {jobs.map((j) => {
            const final = j.status === "error" && !j.retrying;
            return (
              <li
                key={j.id}
                className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm ${
                  final ? "bg-red-50 text-red-700" : "bg-gray-50 text-gray-600"
                }`}
              >
                {!final && (
                  <span className="inline-block w-4 h-4 border-2 border-gray-300 border-t-black rounded-full animate-spin shrink-0" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="font-medium">
                    {final
                      ? "Couldn't add a recipe"
                      : j.retrying
                        ? `Hit a snag, retrying (try ${j.attempts} of ${maxTries})…`
                        : j.attempts > 1
                          ? `Adding a recipe (try ${j.attempts} of ${maxTries})…`
                          : "Adding a recipe…"}
                  </p>
                  <p className="text-xs opacity-70 truncate">{j.status === "error" ? j.error : j.url}</p>
                </div>
                {final && (
                  <button onClick={() => dismissJob(j.id)} className="text-xs underline shrink-0">
                    Dismiss
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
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
        {tab === "extract" ? <ExtractScreen onQueued={() => setTab("recipes")} /> : <RecipesScreen />}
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
