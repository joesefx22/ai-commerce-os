import { NextRequest, NextResponse } from "next/server";
import { runCustomerServiceAgent, type HistoryRow } from "@/lib/ai/cs-agent";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  const expectedSecret = process.env.MONITORING_WEBHOOK_SECRET;
  const incomingSecret = req.headers.get("x-monitoring-secret");

  if (expectedSecret && incomingSecret !== expectedSecret) {
    return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
  }

  let body: { message?: string; history?: HistoryRow[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const message = String(body.message || "").trim();
  if (!message) {
    return NextResponse.json({ ok: false, error: "Missing message" }, { status: 400 });
  }

  try {
    const result = await runCustomerServiceAgent({
      channel: "sim",
      senderId: "eval_runner",
      customerName: "Eval Tester",
      messageText: message,
      evalMode: true,
      customHistory: Array.isArray(body.history) ? body.history : [],
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}