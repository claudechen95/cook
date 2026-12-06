import { NextResponse } from "next/server";
import { listJobs } from "@/lib/kv";

export async function GET() {
  try {
    return NextResponse.json({ jobs: await listJobs() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ jobs: [] });
  }
}
