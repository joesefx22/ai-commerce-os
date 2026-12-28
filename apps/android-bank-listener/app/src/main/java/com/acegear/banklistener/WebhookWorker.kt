package com.acegear.banklistener

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import org.json.JSONObject
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

class WebhookWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val packageName = inputData.getString("packageName") ?: return Result.failure()
        val rawText = inputData.getString("rawText") ?: return Result.failure()

        val webhookUrl = Config.getWebhookUrl(applicationContext)
        val secret = Config.getHmacSecret(applicationContext)

        if (secret.isBlank()) {
            Config.saveLastStatus(applicationContext, "⚠️ مفتاح HMAC غير مضبوط في التطبيق")
            return Result.failure()
        }

        val payloadJson = JSONObject().apply {
            put("source", "android_app")
            put("packageName", packageName)
            put("rawText", rawText)
        }.toString()

        val signature = hmacSha256Hex(payloadJson, secret)

        return try {
            val conn = (URL(webhookUrl).openConnection() as HttpURLConnection).apply {
                requestMethod = "POST"
                connectTimeout = 15000
                readTimeout = 15000
                doOutput = true
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("x-bank-signature", signature)
            }

            OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                writer.write(payloadJson)
                writer.flush()
            }

            val code = conn.responseCode
            val responseText = try {
                val stream = if (code in 200..299) conn.inputStream else conn.errorStream
                stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }?.take(180) ?: ""
            } catch (_: Exception) {
                ""
            } finally {
                conn.disconnect()
            }

            when {
                code in 200..299 -> {
                    Config.saveLastStatus(applicationContext, "✅ تم الإرسال بنجاح (HTTP $code): $responseText")
                    Result.success()
                }
                code in 500..599 || code == 429 -> {
                    Config.saveLastStatus(applicationContext, "⏳ السيرفر مشغول (HTTP $code) — جاري إعادة المحاولة")
                    Result.retry()
                }
                else -> {
                    Config.saveLastStatus(applicationContext, "❌ رفض السيرفر (HTTP $code): $responseText")
                    Result.failure()
                }
            }
        } catch (e: Exception) {
            Config.saveLastStatus(applicationContext, "📶 لا يوجد اتصال — محفوظ في الطابور لإعادة الإرسال")
            Result.retry()
        }
    }

    private fun hmacSha256Hex(data: String, secret: String): String {
        val mac = Mac.getInstance("HmacSHA256")
        mac.init(SecretKeySpec(secret.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        return mac.doFinal(data.toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
    }
}
