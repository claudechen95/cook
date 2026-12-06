import { NextResponse } from "next/server";
import { deleteRecipe, getRecipe } from "@/lib/kv";
import { removeCachedVideo } from "@/lib/videos";

export async function DELETE(
  _: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const recipe = await getRecipe(id);
    await deleteRecipe(id);
    if (recipe?.igUrl) await removeCachedVideo(recipe.igUrl);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("Delete recipe error:", err);
    return NextResponse.json({ error: "Failed to delete recipe" }, { status: 500 });
  }
}
