import { createHmac, timingSafeEqual } from "node:crypto";

// قائمة حزم تطبيقات البنوك المصرية وتطبيق InstaPay الرسمية فقط
export const DEFAULT_ALLOWED_BANK_PACKAGES = new Set<string>([
  "com.egyptianbanks.instapay",   // InstaPay Egypt Official
  "com.nbe.mobile",               // NBE الأهلي المصري
  "com.cib.cibmobile",            // CIB
  "com.banquemisr.bm",            // Banque Misr بنك مصر
  "com.qnb.egypt",                // QNB Alahli
  "com.alexbank.mobile",          // AlexBank
  "com.aaib.mobile",              // AAIB
  "com.faisalbank.mobile",        // Faisal Islamic Bank
]);

export function verifyBankHmac(rawBody: string, signatureHeader: string | null): boolean {
  const secret = process.env.BANK_WEBHOOK_HMAC_SECRET;
  if (!secret || !signatureHeader) return false;

  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const cleanSig = signatureHeader.replace(/^sha256=/i, "").trim().toLowerCase();

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(cleanSig, "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function isAllowedBankPackage(packageName: string): boolean {
  const extra = (process.env.ALLOWED_BANK_PACKAGES || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = new Set([...DEFAULT_ALLOWED_BANK_PACKAGES, ...extra]);
  return allowed.has(packageName.trim());
}

export interface ParsedBankTransfer {
  isCredit: boolean;
  amountMinor: number | null;
  balanceAfterMinor: number | null;
  referenceId: string | null;
  accountLast4: string | null;
}

function toMinor(numStr: string): number | null {
  const cleaned = numStr.replace(/,/g, "").trim();
  const val = Number(cleaned);
  if (!Number.isFinite(val) || val <= 0) return null;
  return Math.round(val * 100);
}

export function parseBankNotification(rawText: string): ParsedBankTransfer {
  const text = rawText.replace(/\s+/g, " ").trim();

  // التأكد إنه تحويل وارد (إيداع) وليس خصم أو سحب أو شراء
  const debitPattern = /(خصم|سحب|تم تحويل مبلغ من|شراء|دفع فاتورة|debited|withdrawn|paid to|sent to|transferred to)/i;
  const creditPattern = /(إيداع|ايداع|إضافة|اضافة|استلام|تحويل وارد|تم إضافة|credit|credited|received|deposited|incoming)/i;
  const isCredit = creditPattern.test(text) && !debitPattern.test(text);

  // استخراج مبلغ التحويل
  const amountMatch =
    text.match(/(?:مبلغ|قيمة|amount|egp|ج\.م|جم|le)\s*[:\-]?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i) ||
    text.match(/([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)\s*(?:egp|ج\.م|جم|جنيه)/i);

  // استخراج الرصيد المتاح بعد العملية
  const balanceMatch = text.match(
    /(?:رصيدك|الرصيد المتاح|الرصيد|avl\.?\s*bal|available\s*balance|balance)\s*(?:الحالي|المتاح|هو|is|:|\-)?\s*(?:egp|ج\.م|جم)?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/i
  );

  // استخراج الرقم المرجعي
  const refMatch = text.match(
    /(?:مرجع|الرقم المرجعي|رقم العملية|ref\.?|rrn|trx|txid)\s*[:#\-]?\s*([A-Za-z0-9\-]{5,40})/i
  );

  // استخراج آخر 4 أرقام من الحساب
  const accMatch = text.match(/(?:حسابك|حساب|a\/c|acct|account)[^0-9]{0,15}(?:\*+|x+)?([0-9]{4})\b/i);

  return {
    isCredit,
    amountMinor: amountMatch ? toMinor(amountMatch[1]) : null,
    balanceAfterMinor: balanceMatch ? toMinor(balanceMatch[1]) : null,
    referenceId: refMatch ? refMatch[1].trim() : null,
    accountLast4: accMatch ? accMatch[1] : null,
  };
}
