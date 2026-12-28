package com.acegear.banklistener

import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.workDataOf

class MainActivity : AppCompatActivity() {

    private lateinit var permissionStatusView: TextView
    private lateinit var lastStatusView: TextView
    private lateinit var urlInput: EditText
    private lateinit var secretInput: EditText

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        title = "Ace Bank Shield"

        val pad = (18 * resources.displayMetrics.density).toInt()
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setPadding(pad, pad, pad, pad)
        }

        val header = TextView(this).apply {
            text = "🛡️ درع رصد تحويلات InstaPay والبنك\nيقرأ إشعارات التطبيقات البنكية الرسمية فقط ولا يقرأ SMS العادية."
            textSize = 15f
            setPadding(0, 0, 0, pad)
        }
        root.addView(header)

        permissionStatusView = TextView(this).apply {
            textSize = 14f
            setPadding(0, 0, 0, pad / 2)
        }
        root.addView(permissionStatusView)

        val grantBtn = Button(this).apply {
            text = "1️⃣ تفعيل صلاحية قراءة الإشعارات"
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
            }
        }
        root.addView(grantBtn)

        val urlLabel = TextView(this).apply {
            text = "\nرابط السيرفر (Webhook URL):"
            textSize = 14f
        }
        root.addView(urlLabel)

        urlInput = EditText(this).apply {
            setText(Config.getWebhookUrl(this@MainActivity))
            inputType = InputType.TYPE_TEXT_VARIATION_URI
            layoutDirection = View.LAYOUT_DIRECTION_LTR
        }
        root.addView(urlInput)

        val secretLabel = TextView(this).apply {
            text = "\nمفتاح التشفير (BANK_WEBHOOK_HMAC_SECRET):"
            textSize = 14f
        }
        root.addView(secretLabel)

        secretInput = EditText(this).apply {
            setText(Config.getHmacSecret(this@MainActivity))
            hint = "الصق مفتاح HMAC هنا"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            layoutDirection = View.LAYOUT_DIRECTION_LTR
        }
        root.addView(secretInput)

        val saveBtn = Button(this).apply {
            text = "2️⃣ حفظ الإعدادات"
            setOnClickListener {
                Config.saveSettings(
                    this@MainActivity,
                    urlInput.text.toString(),
                    secretInput.text.toString()
                )
                Toast.makeText(this@MainActivity, "✅ تم حفظ الإعدادات بنجاح", Toast.LENGTH_SHORT).show()
                refreshStatus()
            }
        }
        root.addView(saveBtn)

        val testBtn = Button(this).apply {
            text = "3️⃣ إرسال اختبار آمن إلى 7oksha"
            setOnClickListener {
                Config.saveSettings(
                    this@MainActivity,
                    urlInput.text.toString(),
                    secretInput.text.toString()
                )
                if (Config.getHmacSecret(this@MainActivity).isBlank()) {
                    Toast.makeText(this@MainActivity, "أدخل مفتاح HMAC أولاً", Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                val req = OneTimeWorkRequestBuilder<WebhookWorker>()
                    .setConstraints(
                        Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build()
                    )
                    .setInputData(
                        workDataOf(
                            "packageName" to "com.egyptianbanks.instapay",
                            "rawText" to "تم إيداع مبلغ 10.17 جم عبر IPN مرجع APP-TEST-${System.currentTimeMillis()}"
                        )
                    )
                    .build()
                WorkManager.getInstance(applicationContext).enqueue(req)
                Toast.makeText(this@MainActivity, "🚀 تم إرسال الاختبار — راجع 7oksha خلال ثواني", Toast.LENGTH_LONG).show()
                lastStatusView.postDelayed({ refreshStatus() }, 3000)
            }
        }
        root.addView(testBtn)

        val refreshBtn = Button(this).apply {
            text = "🔄 تحديث آخر حالة"
            setOnClickListener { refreshStatus() }
        }
        root.addView(refreshBtn)

        lastStatusView = TextView(this).apply {
            textSize = 13f
            setPadding(0, pad, 0, pad)
        }
        root.addView(lastStatusView)

        val scroll = ScrollView(this).apply { addView(root) }
        setContentView(scroll)
    }

    override fun onResume() {
        super.onResume()
        refreshStatus()
    }

    private fun refreshStatus() {
        val enabled = NotificationManagerCompat
            .getEnabledListenerPackages(this)
            .contains(packageName)

        permissionStatusView.text = if (enabled) {
            "حالة الصلاحية: ✅ مفعّلة (التطبيق يراقب إشعارات البنك في الخلفية)"
        } else {
            "حالة الصلاحية: ❌ غير مفعّلة — اضغط الزر بالأسفل وفعّل Ace Bank Shield"
        }

        lastStatusView.text = "آخر حالة اتصال:\n${Config.getLastStatus(this)}"
    }
}
