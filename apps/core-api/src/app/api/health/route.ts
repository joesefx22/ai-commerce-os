import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(): Promise<NextResponse> {
  return NextResponse.json({
    ok: true,
    service: "ai-commerce-os-core-api",
    timestamp: new Date().toISOString(),
  });
}
