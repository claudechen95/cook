import { NextResponse } from "next/server";
import { deleteRecipe, getRecipe, getRecipes } from "@/lib/kv";
import { removeCachedVideo, shortcode } from "@/lib/videos";

export async function DELETE(
  _: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const recipe = await getRecipe(id);
    await deleteRecipe(id);
    // Two recipes can come from the same post and share one stored video; keep it while any remain.
    if (recipe?.igUrl) {
      const code = shortcode(recipe.igUrl);
      const stillUsed = (await getRecipes()).some((r) => r.igUrl && shortcode(r.igUrl) === code);
      if (!stillUsed) await removeCachedVideo(recipe.igUrl);
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Delete recipe error:", err);
    return NextResponse.json({ error: "Failed to delete recipe" }, { status: 500 });
  }
}
