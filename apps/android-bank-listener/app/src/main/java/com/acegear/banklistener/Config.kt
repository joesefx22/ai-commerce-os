package com.acegear.banklistener

import android.content.Context
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

object Config {
    private const val PREFS = "ace_bank_shield_prefs"
    private const val KEY_URL = "webhook_url"
    private const val KEY_SECRET = "hmac_secret"
    private const val KEY_LAST_STATUS = "last_status"

    const val DEFAULT_WEBHOOK_URL = "https://ai-commerce-os-core-api.vercel.app/api/webhooks/payments"

    // يُسمح فقط بقراءة إشعارات التطبيقات الرسمية للبنوك و InstaPay (ممنوع قراءة رسائل SMS العادية)
    val ALLOWED_PACKAGES = setOf(
        "com.egyptianbanks.instapay",
        "com.nbe.mobile",
        "com.cib.cibmobile",
        "com.banquemisr.bm",
        "com.qnb.egypt",
        "com.alexbank.mobile",
        "com.aaib.mobile",
        "com.faisalbank.mobile"
    )

    fun getWebhookUrl(ctx: Context): String {
        val sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return sp.getString(KEY_URL, DEFAULT_WEBHOOK_URL)?.trim().takeUnless { it.isNullOrEmpty() }
            ?: DEFAULT_WEBHOOK_URL
    }

    fun getHmacSecret(ctx: Context): String {
        val sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return sp.getString(KEY_SECRET, "")?.trim() ?: ""
    }

    fun saveSettings(ctx: Context, url: String, secret: String) {
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_URL, url.trim())
            .putString(KEY_SECRET, secret.trim())
            .apply()
    }

    fun getLastStatus(ctx: Context): String {
        val sp = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        return sp.getString(KEY_LAST_STATUS, "بانتظار أول إشعار تحويل بنكي...") ?: ""
    }

    fun saveLastStatus(ctx: Context, status: String) {
        val time = SimpleDateFormat("HH:mm:ss", Locale.US).format(Date())
        ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
            .putString(KEY_LAST_STATUS, "[$time] $status")
            .apply()
    }
}
