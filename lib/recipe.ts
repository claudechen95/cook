import Anthropic from "@anthropic-ai/sdk";
import type { Recipe } from "./types";

const client = new Anthropic();

export class RecipeError extends Error {
  constructor(message: string, readonly status = 500) {
    super(message);
  }
}

/** Turn video frames and/or a caption into a recipe. Throws RecipeError. */
export async function buildRecipe(input: {
  frames?: string[];
  caption?: string;
  igUrl?: string;
}): Promise<Recipe> {
  const { caption, igUrl } = input;
  const frames = input.frames ?? [];

  if (!caption && frames.length === 0) throw new RecipeError("No caption or frames provided", 400);

  const frameCount = frames.length;

  // Build content: interleave labeled frames then the text prompt
  const content: Anthropic.MessageParam["content"] = [];

  if (frameCount > 0) {
    frames.slice(0, 10).forEach((data, i) => {
      content.push({ type: "text", text: `Frame ${i}:` });
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data } });
    });
  }

  const captionSection = caption
    ? `\n\nVIDEO CAPTION (use this as your primary source for the recipe):\n${caption}\n`
    : "";

  const frameInstruction = frameCount > 0
    ? `\n"stepFrameIndices": an array with one entry per step — the index (0–${frameCount - 1}) of the frame that best illustrates that step visually.`
    : "";

  content.push({
    type: "text",
    text: `${captionSection}
Extract the complete recipe from the above.${frameCount > 0 ? " The frames are from the same video — use them to assign visuals to each step." : ""}

Return ONLY a valid JSON object — no markdown, no code fences, no explanation:
{
  "title": "Recipe name",
  "ingredients": [
    {"amount": "1", "unit": "cup", "item": "flour"},
    {"item": "salt to taste"}
  ],
  "steps": ["Step 1 description", "Step 2 description"],${frameCount > 0 ? `
  "stepFrameIndices": [0, 2, 4, 5, 6, 7],` : ""}
  "notes": "Optional tips"
}
${frameInstruction}
"amount", "unit", and "notes" are optional. Return only the JSON object.`,
  });

  let responseText: string;
  try {
    const stream = client.messages.stream({
      model: "claude-opus-4-8",
      max_tokens: 3000,
      thinking: { type: "adaptive" },
      messages: [{ role: "user", content }],
    });
    const msg = await stream.finalMessage();
    responseText = msg.content.find((b) => b.type === "text")?.text ?? "";
  } catch (err) {
    console.error("Claude API error:", err);
    throw new RecipeError("AI analysis failed");
  }

  let recipeData: Partial<Recipe> & { stepFrameIndices?: number[] };
  try {
    const jsonMatch = responseText.match(/\{[\s\S]+\}/);
    if (!jsonMatch) throw new Error("No JSON found");
    recipeData = JSON.parse(jsonMatch[0]);
  } catch {
    throw new RecipeError("Could not parse recipe from AI response");
  }

  const steps = recipeData.steps ?? [];
  const indices = recipeData.stepFrameIndices ?? [];
  const stepFrames =
    frameCount > 0
      ? steps.map((_, i) => {
          const idx =
            indices[i] ?? Math.round((i / Math.max(steps.length - 1, 1)) * (frameCount - 1));
          return frames[Math.min(idx, frameCount - 1)];
        })
      : undefined;

  const recipe: Recipe = {
    id: crypto.randomUUID(),
    igUrl: igUrl ?? "",
    savedAt: new Date().toISOString().split("T")[0],
    title: recipeData.title ?? "Untitled Recipe",
    ingredients: recipeData.ingredients ?? [],
    steps,
    stepFrames,
    notes: recipeData.notes,
  };

  return recipe;
}
