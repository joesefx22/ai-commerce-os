package com.acegear.banklistener

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf
import java.util.concurrent.TimeUnit

class BankNotificationListener : NotificationListenerService() {

    private var lastSignature: String = ""
    private var lastPostedMs: Long = 0L

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName ?: return

        // حاجز أمان أندرويد: تجاهل أي تطبيق غير تطبيقات البنوك و InstaPay الرسمية
        if (pkg !in Config.ALLOWED_PACKAGES) return

        val extras = sbn.notification?.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()

        val body = if (bigText.length > text.length) bigText else text
        val fullText = listOf(title, body).filter { it.isNotBlank() }.joinToString(" - ")
        if (fullText.length < 6) return

        // منع التكرار لو أندرويد حدّث نفس الإشعار خلال 15 ثانية
        val now = System.currentTimeMillis()
        val dedupKey = "$pkg|$fullText"
        if (dedupKey == lastSignature && (now - lastPostedMs) < 15_000L) return
        lastSignature = dedupKey
        lastPostedMs = now

        enqueueWebhook(pkg, fullText)
    }

    private fun enqueueWebhook(packageName: String, rawText: String) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val request = OneTimeWorkRequestBuilder<WebhookWorker>()
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
            .setInputData(
                workDataOf(
                    "packageName" to packageName,
                    "rawText" to rawText
                )
            )
            .build()

        WorkManager.getInstance(applicationContext).enqueue(request)
        Config.saveLastStatus(applicationContext, "📩 تم التقاط إشعار من ($packageName) وجارٍ إرساله...")
    }
}
