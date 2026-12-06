import { NextResponse } from "next/server";
import { deleteJob } from "@/lib/kv";

export async function DELETE(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await deleteJob(id);
  return NextResponse.json({ ok: true });
}
