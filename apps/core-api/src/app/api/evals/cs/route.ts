import { NextRequest, NextResponse } from "next/server";
import { runCustomerServiceAgent, type HistoryRow } from "@/lib/ai/cs-agent";
import { isAuthorizedMonitoringRequest } from "@/lib/security/auth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(req: NextRequest) {
  if (!isAuthorizedMonitoringRequest(req)) {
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
    console.error("POST /api/evals/cs failed:", err);
    return NextResponse.json(
      { ok: false, error: "CS evaluation failed" },
      { status: 500 }
    );
  }
}