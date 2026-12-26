import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "ai-commerce-os-core-api",
    timestamp: new Date().toISOString(),
  });
}
