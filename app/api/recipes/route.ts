import { NextResponse } from "next/server";
import { getRecipes } from "@/lib/kv";

export async function GET() {
  try {
    const recipes = await getRecipes();
    return NextResponse.json({ recipes });
  } catch {
    return NextResponse.json({ recipes: [] });
  }
}
