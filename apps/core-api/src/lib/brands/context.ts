import { getSupabaseAdmin } from "../db/supabase";
import {
  DEFAULT_CLIENT_ID,
  getBrandConfig,
  getBrandConfigOrNull,
  listBrands,
  normalizeBrandId,
  type BrandConfig,
} from "./registry";

const TABLE_NAME = "ops_admin_preferences";

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "42P01" || error.code === "PGRST205") return true;
  return /ops_admin_preferences|does not exist|schema cache/i.test(error.message || "");
}

export async function getActiveBrand(chatId: string | number): Promise<BrandConfig> {
  const key = String(chatId ?? "").trim();
  if (!key) {
    return getBrandConfig(DEFAULT_CLIENT_ID);
  }

  const db = getSupabaseAdmin();
  if (!db) {
    console.warn("getActiveBrand: Supabase admin client unavailable — falling back to ace-gear");
    return getBrandConfig(DEFAULT_CLIENT_ID);
  }

  try {
    const { data, error } = await db
      .from(TABLE_NAME)
      .select("active_client_id")
      .eq("chat_id", key)
      .maybeSingle();

    if (error) {
      if (isMissingTableError(error)) {
        console.warn(
          "getActiveBrand: ops_admin_preferences table not migrated yet (run studio/sql/004_brand_context.sql) — falling back to ace-gear"
        );
      } else {
        console.warn(`getActiveBrand query failed (${error.message}) — falling back to ace-gear`);
      }
      return getBrandConfig(DEFAULT_CLIENT_ID);
    }

    const storedId = (data as { active_client_id?: string | null } | null)?.active_client_id;
    const resolved = getBrandConfigOrNull(storedId);
    if (!resolved) {
      if (storedId) {
        console.warn(`getActiveBrand: unknown stored client_id "${storedId}" — falling back to ace-gear`);
      }
      return getBrandConfig(DEFAULT_CLIENT_ID);
    }

    return resolved;
  } catch (err) {
    console.warn(
      `getActiveBrand unexpected error (${err instanceof Error ? err.message : String(err)}) — falling back to ace-gear`
    );
    return getBrandConfig(DEFAULT_CLIENT_ID);
  }
}

export async function setActiveBrand(
  chatId: string | number,
  clientId: string
): Promise<{ ok: boolean; brand?: BrandConfig; error?: string }> {
  const normalized = normalizeBrandId(clientId);
  const brand = getBrandConfigOrNull(normalized);
  if (!brand) {
    const validList = listBrands()
      .map((b) => `${b.id} (${b.brandName})`)
      .join(" | ");
    return {
      ok: false,
      error: `براند غير معروف: "${clientId}". البراندات المتاحة: ${validList}`,
    };
  }

  const key = String(chatId ?? "").trim();
  if (!key) {
    return { ok: false, error: "معرّف محادثة تليجرام غير صالح." };
  }

  const db = getSupabaseAdmin();
  if (!db) {
    return { ok: false, error: "Supabase غير متصل — راجع مفاتيح الداتابيز." };
  }

  const { error } = await db
    .from(TABLE_NAME)
    .upsert(
      {
        chat_id: key,
        active_client_id: brand.id,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "chat_id" }
    );

  if (error) {
    if (isMissingTableError(error)) {
      return {
        ok: false,
        error:
          "جدول ops_admin_preferences غير موجود بعد في Supabase — نفّذ studio/sql/004_brand_context.sql في Supabase SQL Editor أولاً ثم جرّب تاني.",
      };
    }
    return { ok: false, error: `تعذّر حفظ البراند النشط: ${error.message}` };
  }

  return { ok: true, brand };
}
