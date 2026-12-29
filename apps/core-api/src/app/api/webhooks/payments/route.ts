import { NextRequest, NextResponse } from "next/server";
import { formatEgpFromMinor, getSupabaseAdmin } from "@/lib/db/supabase";
import { revalidateAceGearStore } from "@/lib/integrations/store-revalidate";
import {
  isAllowedBankPackage,
  parseBankNotification,
  verifyBankHmac,
} from "@/lib/security/bank-parser";
import { createPrepaidShipment } from "@/lib/shipping";
import { approvalKeyboard, getAdminChatId, sendTelegramMessage } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

interface IncomingBankPayload {
  packageName?: string;
  source?: "android_app" | "gmail_dkim";
  rawText?: string;
  referenceId?: string;
  amountMinor?: number;
  balanceAfterMinor?: number;
  accountLast4?: string;
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const sig = req.headers.get("x-bank-signature");
  const adminChatId = getAdminChatId();

  // === الحاجز 1: التحقق من توقيع HMAC-SHA256 ===
  if (!verifyBankHmac(rawBody, sig)) {
    if (adminChatId) {
      await sendTelegramMessage(
        adminChatId,
        "🚨 تحذير أمني: تم رفض طلب غير موثّق على Webhook الدفع (توقيع HMAC خاطئ أو مفقود)."
      );
    }
    return NextResponse.json({ ok: false, error: "Invalid HMAC signature" }, { status: 401 });
  }

  let body: IncomingBankPayload;
  try {
    body = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const db = getSupabaseAdmin();
  if (!db) {
    return NextResponse.json({ ok: false, error: "Supabase not configured" }, { status: 500 });
  }

  const source = body.source || "android_app";
  const packageName = String(body.packageName || "").trim();
  const rawText = String(body.rawText || "").trim();

  // === الحاجز 2: منع تزوير الـ SMS (قبول حزم تطبيقات البنوك الرسمية فقط) ===
  if (source === "android_app" && !isAllowedBankPackage(packageName)) {
    const { error: spoofErr } = await db.from("ops_bank_transactions").insert({
      reference_id: `SPOOF-${Date.now()}`,
      source,
      package_name: packageName || "unknown",
      amount_minor: 1,
      status: "suspicious",
      raw_text: rawText.slice(0, 500),
    });
    if (spoofErr) {
      console.error("Failed logging spoof bank tx:", spoofErr.message);
    }

    if (adminChatId) {
      await sendTelegramMessage(
        adminChatId,
        `🚨 محاولة تزوير/رسالة غير موثّقة تم صدّها!\n• التطبيق المرسل: ${packageName || "غير معروف"}\n• النص: ${rawText.slice(0, 250)}\n\nلم يتم اعتماد أي طلب.`
      );
    }
    return NextResponse.json({ ok: false, blocked: true, reason: "Untrusted packageName" }, { status: 403 });
  }

  // استخراج البيانات من نص الإشعار
  const parsed = parseBankNotification(rawText);
  const amountMinor = body.amountMinor ?? parsed.amountMinor;
  const balanceAfterMinor = body.balanceAfterMinor ?? parsed.balanceAfterMinor;
  const accountLast4 = body.accountLast4 ?? parsed.accountLast4;
  const referenceId = body.referenceId || parsed.referenceId || `AUTO-${Date.now()}`;

  if (!parsed.isCredit && !body.amountMinor) {
    return NextResponse.json({ ok: true, ignored: true, reason: "Not an incoming credit" });
  }
  if (!amountMinor || amountMinor <= 0) {
    return NextResponse.json({ ok: false, error: "Could not parse transfer amount" }, { status: 422 });
  }

  // === الحاجز 3: منع تكرار نفس التحويل (Idempotency) ===
  const { data: existingTx } = await db
    .from("ops_bank_transactions")
    .select("id, status")
    .eq("reference_id", referenceId)
    .maybeSingle();

  if (existingTx) {
    return NextResponse.json({ ok: true, duplicate: true, referenceId });
  }

  // === الحاجز 4: فحص آخر 4 أرقام ومعادلة الرصيد التراكمي ===
  const { data: bankState } = await db
    .from("ops_bank_account_state")
    .select("*")
    .eq("id", 1)
    .maybeSingle();

  const suspiciousReasons: string[] = [];
  if (bankState?.account_last4 && accountLast4 && bankState.account_last4 !== accountLast4) {
    suspiciousReasons.push(`آخر 4 أرقام الحساب لا تطابق المسجل (${accountLast4} != ${bankState.account_last4})`);
  }
  if (
    bankState?.last_known_balance_minor !== null &&
    bankState?.last_known_balance_minor !== undefined &&
    balanceAfterMinor !== null &&
    balanceAfterMinor !== undefined
  ) {
    const expectedBal = Number(bankState.last_known_balance_minor) + Number(amountMinor);
    if (expectedBal !== Number(balanceAfterMinor)) {
      suspiciousReasons.push(
        `معادلة الرصيد غير متطابقة (المتوقع ${formatEgpFromMinor(expectedBal)} ج.م لكن المرسل ${formatEgpFromMinor(balanceAfterMinor)} ج.م)`
      );
    }
  }

  if (suspiciousReasons.length > 0) {
    const { error: suspErr } = await db.from("ops_bank_transactions").insert({
      reference_id: referenceId,
      source,
      package_name: packageName,
      amount_minor: amountMinor,
      balance_after_minor: balanceAfterMinor,
      status: "suspicious",
      raw_text: rawText.slice(0, 500),
    });
    if (suspErr) {
      console.error("Failed logging suspicious bank tx:", suspErr.message);
    }

    if (adminChatId) {
      await sendTelegramMessage(
        adminChatId,
        `🚨 تم إيقاف تحويل مشبوه (درع الأمان الرباعي)!\n• المبلغ: ${formatEgpFromMinor(amountMinor)} ج.م\n• المرجع: ${referenceId}\n• السبب: ${suspiciousReasons.join(" | ")}\n\nراجع حسابك البنكي بنفسك أولاً (لو سحبت فلوس مؤخراً حدّث الرصيد بأمر /set_bank).`
      );
    }
    return NextResponse.json({ ok: false, suspicious: true, reasons: suspiciousReasons }, { status: 409 });
  }

  // البحث عن طلب InstaPay معلق يطابق المبلغ بالقرش بالظبط
  const { data: matchedOrders } = await db
    .from("v_ops_recent_orders")
    .select("*")
    .eq("payment_method", "instapay")
    .eq("payment_status", "pending")
    .eq("order_status", "pending_confirmation")
    .eq("expected_amount_minor", amountMinor);

  const matched = matchedOrders && matchedOrders.length === 1 ? matchedOrders[0] : null;
  const maxAutoMinor = Math.round(Number(process.env.AUTO_APPROVE_MAX_EGP || 2000) * 100);

  // حالة أ: لا يوجد تطابق دقيق (مثلاً العميل نسي الكسور) أو المبلغ فوق سقف الأتمتة -> موافقة يدوية على تليجرام
  if (!matched || amountMinor > maxAutoMinor) {
    const approvalId = `pay_${Date.now()}`;
    const reason = !matched
      ? "لم يتم العثور على طلب مطابق بنفس القروش بالظبط (ربما العميل حوّل الرقم الصحيح ونسي الكسور)."
      : `المبلغ (${formatEgpFromMinor(amountMinor)} ج.م) يتجاوز سقف الأتمتة (${formatEgpFromMinor(maxAutoMinor)} ج.م).`;

    const { error: txErr } = await db.from("ops_bank_transactions").insert({
      reference_id: referenceId,
      source,
      package_name: packageName,
      amount_minor: amountMinor,
      balance_after_minor: balanceAfterMinor,
      matched_order_id: matched?.id ?? null,
      status: "needs_review",
      raw_text: rawText.slice(0, 500),
    });
    if (txErr) {
      console.error("Failed inserting needs_review bank tx:", txErr.message);
      return NextResponse.json({ ok: false, error: "Failed to persist bank transaction" }, { status: 500 });
    }

    if (balanceAfterMinor !== null && balanceAfterMinor !== undefined) {
      const { error: balErr } = await db
        .from("ops_bank_account_state")
        .update({ last_known_balance_minor: balanceAfterMinor, updated_at: new Date().toISOString() })
        .eq("id", 1);
      if (balErr) {
        console.error("Failed updating bank balance state:", balErr.message);
      }
    }

    if (matched) {
      const { error: apprErr } = await db.from("ops_pending_approvals").insert({
        id: approvalId,
        task_type: "confirm_instapay",
        status: "pending",
        payload: {
          order_id: matched.id,
          reference_id: referenceId,
          amount_minor: amountMinor,
          customer_name: matched.customer_name,
        },
      });
      if (apprErr) {
        console.error("Failed inserting pending approval:", apprErr.message);
      }
    }

    if (adminChatId) {
      const msg = matched
        ? `🟡 وصل تحويل InstaPay موثّق — يحتاج موافقتك قبل الشحن:\n• الطلب: #${matched.id} (${matched.customer_name})\n• المبلغ: ${formatEgpFromMinor(amountMinor)} ج.م\n• المرجع: ${referenceId}\n• السبب: ${reason}`
        : `🟡 وصل تحويل InstaPay موثّق بدون تطابق تلقائي:\n• المبلغ: ${formatEgpFromMinor(amountMinor)} ج.م\n• المرجع: ${referenceId}\n• السبب: ${reason}\n• ابعت /orders لمراجعة الطلبات المعلقة.`;

      await sendTelegramMessage(adminChatId, msg, matched ? approvalKeyboard(approvalId) : undefined);
    }

    return NextResponse.json({ ok: true, status: "needs_review", orderId: matched?.id ?? null });
  }

  // حالة ب: تطابق 100% وتحت السقف -> تأكيد ذري + شحن أوتوماتيك!
  const { data: confirmed, error: rpcErr } = await db.rpc("confirm_instapay_order_atomic", {
    p_order_id: matched.id,
    p_reference_id: referenceId,
    p_amount_minor: amountMinor,
  });

  if (rpcErr) {
    console.error(`confirm_instapay_order_atomic failed for order #${matched.id}:`, rpcErr.message);
    return NextResponse.json({ ok: false, error: "Order confirmation failed" }, { status: 500 });
  }

  try {
    await revalidateAceGearStore({ event: "auto_instapay_confirmed" });
  } catch (revalErr) {
    console.warn(
      "Payments webhook storefront revalidation failed:",
      revalErr instanceof Error ? revalErr.message : String(revalErr)
    );
  }

  const { error: matchedTxErr } = await db.from("ops_bank_transactions").insert({
    reference_id: referenceId,
    source,
    package_name: packageName,
    amount_minor: amountMinor,
    balance_after_minor: balanceAfterMinor,
    matched_order_id: matched.id,
    status: "matched",
    raw_text: rawText.slice(0, 500),
  });
  let txAuditWarn = "";
  if (matchedTxErr) {
    console.error("Failed inserting matched bank tx:", matchedTxErr.message);
    txAuditWarn = `\n⚠️ تعذر تسجيل سجل التحويل البنكي في ops_bank_transactions: ${matchedTxErr.message}`;
  }

  if (balanceAfterMinor !== null && balanceAfterMinor !== undefined) {
    const { error: balErr } = await db
      .from("ops_bank_account_state")
      .update({ last_known_balance_minor: balanceAfterMinor, updated_at: new Date().toISOString() })
      .eq("id", 1);
    if (balErr) {
      console.error("Failed updating bank balance state:", balErr.message);
    }
  }

  let shippingNote = "";
  if (!confirmed?.already_paid) {
    try {
      const shipment = await createPrepaidShipment({
        orderId: matched.id,
        customerName: confirmed.customer_name,
        customerPhone: confirmed.customer_phone,
        shippingAddress: confirmed.shipping_address,
      });
      shippingNote = shipment.note;
    } catch (shipErr) {
      shippingNote = `⚠️ تم تأكيد الدفع لكن تعذر إصدار الشحن تلقائياً: ${
        shipErr instanceof Error ? shipErr.message : String(shipErr)
      }`;
    }
  }

  if (adminChatId) {
    await sendTelegramMessage(
      adminChatId,
      `✅ تم رصد تحويل InstaPay وتأكيد الطلب أوتوماتيك!\n\n• رقم الطلب: #${matched.id}\n• العميل: ${matched.customer_name} (${matched.customer_phone})\n• المبلغ المستلم: ${formatEgpFromMinor(amountMinor)} ج.م\n• المرجع البنكي: ${referenceId}\n• الشحن: ${shippingNote}${txAuditWarn}`
    );
  }

  return NextResponse.json({
    ok: true,
    status: "matched_and_confirmed",
    orderId: matched.id,
    shippingNote,
  });
}
