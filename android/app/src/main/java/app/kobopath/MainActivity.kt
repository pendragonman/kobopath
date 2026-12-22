package app.kobopath

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import android.provider.Telephony
import android.text.format.DateUtils
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import androidx.core.app.NotificationManagerCompat

// One screen: connection status, the SMS permission, a one-off import of
// recent bank SMS, and a way into the KoboPath web app. Everything else
// happens in the background (SmsReceiver → SendWorker).
class MainActivity : Activity() {
    private lateinit var store: Store
    private lateinit var content: LinearLayout

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = Store(this)
        content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(22), dp(36), dp(22), dp(28))
        }
        setContentView(ScrollView(this).apply {
            setBackgroundColor(BG)
            addView(content)
        })
        handleConnectLink(intent)
        render()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        handleConnectLink(intent)
    }

    override fun onResume() {
        super.onResume()
        render()
        checkForUpdate()
        // Let the website know it's connected, and with which permissions.
        if (store.connected) {
            CheckIn.schedule(this)
            CheckIn.now(this) { runOnUiThread { render() } }
            // Anything still waiting goes now.
            if (store.queued() > 0) Sender.now(this)
        }
    }

    // A newer version on KoboPath's download page, if there is one.
    private var newerVersion: Int? = null

    private fun checkForUpdate() {
        Thread {
            val latest = try {
                val connection = URL(BuildConfig.RELEASE_URL + "/version.json").openConnection() as HttpURLConnection
                connection.connectTimeout = 10_000
                connection.readTimeout = 10_000
                connection.instanceFollowRedirects = true
                try {
                    if (connection.responseCode == 200) {
                        JSONObject(connection.inputStream.bufferedReader().use { it.readText() }).optInt("versionCode", 0)
                    } else 0
                } finally {
                    connection.disconnect()
                }
            } catch (e: Exception) {
                0
            }
            if (latest > BuildConfig.VERSION_CODE) {
                runOnUiThread {
                    newerVersion = latest
                    render()
                }
            }
        }.start()
    }

    // kobopath://connect?token=…&api=…&name=… from KoboPath's Bank alerts page.
    private fun handleConnectLink(intent: Intent?) {
        val uri = intent?.data ?: return
        if (uri.scheme != "kobopath" || uri.host != "connect") return
        setIntent(Intent(this, MainActivity::class.java))
        val token = uri.getQueryParameter("token")
        val api = uri.getQueryParameter("api")
        val name = uri.getQueryParameter("name") ?: "your"
        val apiHost = api?.let { Uri.parse(it).host }
        if (token.isNullOrBlank() || api.isNullOrBlank() || apiHost != BuildConfig.API_HOST || !api.startsWith("https://")) {
            Toast.makeText(this, "That link didn’t come from KoboPath.", Toast.LENGTH_LONG).show()
            return
        }
        AlertDialog.Builder(this)
            .setTitle("Connect this phone?")
            .setMessage("Bank SMS on this phone will be added to $name’s KoboPath account. Only connect your own account.")
            .setPositiveButton("Connect") { _, _ ->
                store.token = token
                store.api = api
                store.name = name
                Toast.makeText(this, "Connected", Toast.LENGTH_SHORT).show()
                CheckIn.schedule(this)
                CheckIn.now(this) { runOnUiThread { render() } }
                render()
                if (!hasSmsPermission()) askForPermissions()
            }
            .setNegativeButton("Cancel", null)
            .show()
    }

    private fun hasSmsPermission() =
        checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED &&
            checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED

    private fun askForPermissions() {
        val wanted = mutableListOf(Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS)
        if (Build.VERSION.SDK_INT >= 33) wanted += Manifest.permission.POST_NOTIFICATIONS
        requestPermissions(wanted.toTypedArray(), REQUEST_PERMISSIONS)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQUEST_PERMISSIONS) {
            if (!hasSmsPermission()) blockedHint = true
            render()
            CheckIn.now(this)
        }
    }

    private var blockedHint = false

    private fun render() {
        content.removeAllViews()
        content.addView(text("KoboPath", 30f, Color.WHITE, bold = true, serif = true))
        content.addView(text("Bank alerts, added automatically", 15f, MUTED).also { it.setPadding(0, dp(4), 0, dp(22)) })

        newerVersion?.let {
            content.addView(card {
                addView(text("Update available", 17f, Color.WHITE, bold = true))
                addView(text("A newer KoboPath is ready. Download it, open the file and tap Update; you stay connected.", 14f, MUTED)
                    .also { v -> v.setPadding(0, dp(6), 0, 0) })
                addView(button("Update", primary = true) {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.RELEASE_URL + "/kobopath.apk")))
                })
            })
        }

        val connected = store.connected
        val permitted = hasSmsPermission()

        content.addView(card {
            addView(step(1, "Connect to your account", connected,
                if (connected) "Connected to ${store.name}’s KoboPath."
                else "Open KoboPath in Chrome, go to Bank alerts and tap “Connect the app”."))
            if (!connected) addView(button("Open KoboPath", primary = true) { openWeb("/alerts") })
        })

        content.addView(card {
            addView(step(2, "Allow reading bank SMS", permitted,
                if (permitted) "KoboPath adds each bank SMS as it arrives."
                else "Only bank alerts are sent. OTPs, codes and personal messages never leave your phone."))
            if (!permitted) addView(button("Allow", primary = connected) { askForPermissions() })
            if (!permitted && blockedHint) {
                addView(text(
                    "If Android says this is a restricted setting: open App info, tap ⋮ (top right) → “Allow restricted settings”, then come back and tap Allow.",
                    14f, WARN,
                ).also { it.setPadding(0, dp(10), 0, 0) })
                addView(button("Open App info", primary = false) {
                    startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
                })
            }
        })

        val reading = NotificationManagerCompat.getEnabledListenerPackages(this).contains(packageName)
        content.addView(card {
            addView(step(3, "Read bank app notifications", reading,
                if (reading) "Alerts from OPay, Moniepoint, Kuda and other bank apps are added too."
                else "For banks that alert in their app instead of by SMS. Only bank and wallet apps are read."))
            if (!reading) {
                addView(button("Turn on", primary = connected && permitted) {
                    startActivity(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                    Toast.makeText(this@MainActivity, "Find KoboPath in the list and turn it on.", Toast.LENGTH_LONG).show()
                })
                addView(text(
                    "If KoboPath is greyed out there: open App info, tap ⋮ → “Allow restricted settings”, then try again.",
                    13f, MUTED,
                ).also { it.setPadding(0, dp(10), 0, 0) })
            }
        })

        // Battery saving is the usual reason alerts arrive late or not at all.
        val awake = getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(packageName)
        content.addView(card {
            addView(step(4, "Keep KoboPath awake", awake,
                if (awake) "Battery saving won’t delay your alerts."
                else "Your phone puts apps to sleep to save battery, which makes alerts late. KoboPath only wakes up when a bank alert arrives."))
            if (!awake) {
                addView(button("Allow", primary = connected && permitted && reading) { stayAwake() })
                addView(text(
                    "On Samsung also check Settings → Battery → Background usage limits: KoboPath should not be under “Sleeping” or “Deep sleeping” apps.",
                    13f, MUTED,
                ).also { it.setPadding(0, dp(10), 0, 0) })
            }
        })

        val seen = store.seen()
        if (connected && reading) {
            content.addView(card {
                addView(text("Bank notifications seen", 17f, Color.WHITE, bold = true))
                if (seen.isEmpty()) {
                    addView(text("None yet. The next one from a bank app shows here, with what happened to it.", 14f, MUTED)
                        .also { it.setPadding(0, dp(6), 0, 0) })
                }
                for (item in seen) {
                    val time = DateUtils.formatDateTime(
                        this@MainActivity, item.at,
                        DateUtils.FORMAT_SHOW_TIME or DateUtils.FORMAT_SHOW_DATE or DateUtils.FORMAT_ABBREV_ALL,
                    )
                    addView(text("${item.app} · $time", 14f, Color.WHITE).also { it.setPadding(0, dp(10), 0, 0) })
                    addView(text(item.outcome, 13f, MUTED))
                }
                if (seen.any { it.outcome.contains("Android hid") }) {
                    addView(text(
                        "Android is hiding some messages from KoboPath. In Settings → Notifications → Advanced settings, turn off “Enhanced notifications” (or “Notification assistant”).",
                        13f, WARN,
                    ).also { it.setPadding(0, dp(10), 0, 0) })
                }
            })
        }

        if (connected && permitted) {
            content.addView(card {
                addView(text("Add your recent bank SMS", 17f, Color.WHITE, bold = true))
                addView(text("Adds bank alerts from the last 30 days. Anything already in KoboPath is skipped.", 14f, MUTED)
                    .also { it.setPadding(0, dp(6), 0, 0) })
                addView(button("Add last 30 days", primary = false) { importRecent() })
            })
        }

        store.lastAdded?.let {
            content.addView(text("Last added: $it", 14f, MUTED).also { v -> v.setPadding(dp(4), dp(18), dp(4), 0) })
        }
        val waiting = store.queued()
        if (waiting > 0) {
            content.addView(text("$waiting waiting to send (they go when you’re online).", 14f, MUTED)
                .also { it.setPadding(dp(4), dp(6), dp(4), 0) })
        }

        content.addView(button("Open KoboPath", primary = connected && permitted) { openWeb("/") }.also {
            (it.layoutParams as LinearLayout.LayoutParams).topMargin = dp(22)
        })
        content.addView(text("Version ${BuildConfig.VERSION_NAME}", 12f, MUTED).also {
            it.setPadding(dp(4), dp(16), dp(4), 0)
            it.gravity = Gravity.CENTER
        })
        if (connected) {
            content.addView(button("Disconnect this phone", primary = false) {
                AlertDialog.Builder(this)
                    .setTitle("Disconnect?")
                    .setMessage("Bank SMS will stop being added until you connect again.")
                    .setPositiveButton("Disconnect") { _, _ -> CheckIn.bye(this) { runOnUiThread { render() } } }
                    .setNegativeButton("Cancel", null)
                    .show()
            })
        }
    }

    private fun stayAwake() {
        try {
            startActivity(Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:$packageName")))
        } catch (e: ActivityNotFoundException) {
            startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
    }

    // The last 30 days of bank SMS, sent in the background.
    private fun importRecent() {
        Toast.makeText(this, "Looking through your SMS…", Toast.LENGTH_SHORT).show()
        Thread {
            val since = System.currentTimeMillis() - 30L * 24 * 60 * 60 * 1000
            val found = mutableListOf<Pending>()
            try {
                contentResolver.query(
                    Telephony.Sms.Inbox.CONTENT_URI,
                    arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
                    "${Telephony.Sms.DATE} >= ?",
                    arrayOf(since.toString()),
                    "${Telephony.Sms.DATE} ASC",
                )?.use { cursor ->
                    while (cursor.moveToNext()) {
                        val sender = cursor.getString(0)
                        val body = cursor.getString(1) ?: continue
                        if (BankSms.looksLikeAlert(sender, body)) found += Pending(body.trim(), sender, cursor.getLong(2), backfill = true)
                    }
                }
            } catch (e: SecurityException) {
                // permission was taken away
            }
            runOnUiThread {
                if (found.isEmpty()) {
                    Toast.makeText(this, "No bank SMS found in the last 30 days.", Toast.LENGTH_LONG).show()
                } else {
                    store.enqueue(found)
                    SendWorker.schedule(this)
                    Sender.now(this)
                    Toast.makeText(this, "Adding ${found.size} bank SMS. You’ll get a notification when it’s done.", Toast.LENGTH_LONG).show()
                }
                render()
            }
        }.start()
    }

    private fun openWeb(path: String) {
        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(BuildConfig.WEB_URL + path)))
    }

    // ---- small view helpers ----

    private fun dp(value: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value.toFloat(), resources.displayMetrics).toInt()

    private fun text(value: String, size: Float, color: Int, bold: Boolean = false, serif: Boolean = false) =
        TextView(this).apply {
            text = value
            textSize = size
            setTextColor(color)
            setLineSpacing(0f, 1.15f)
            typeface = Typeface.create(if (serif) Typeface.SERIF else Typeface.SANS_SERIF, if (bold) Typeface.BOLD else Typeface.NORMAL)
        }

    private fun card(build: LinearLayout.() -> Unit) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(dp(18), dp(16), dp(18), dp(16))
        background = GradientDrawable().apply {
            setColor(CARD)
            cornerRadius = dp(16).toFloat()
            setStroke(dp(1), BORDER)
        }
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT)
            .apply { bottomMargin = dp(12) }
        build()
    }

    private fun step(number: Int, title: String, done: Boolean, detail: String) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        addView(LinearLayout(this@MainActivity).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            addView(TextView(this@MainActivity).apply {
                text = if (done) "✓" else number.toString()
                textSize = 14f
                gravity = Gravity.CENTER
                setTextColor(if (done) BG else ACCENT)
                typeface = Typeface.DEFAULT_BOLD
                background = GradientDrawable().apply {
                    shape = GradientDrawable.OVAL
                    if (done) setColor(ACCENT) else setStroke(dp(2), ACCENT)
                }
                layoutParams = LinearLayout.LayoutParams(dp(28), dp(28)).apply { rightMargin = dp(12) }
            })
            addView(text(title, 17f, Color.WHITE, bold = true))
        })
        addView(text(detail, 14f, MUTED).also { it.setPadding(dp(40), dp(6), 0, 0) })
    }

    private fun button(label: String, primary: Boolean, onClick: (View) -> Unit) = Button(this).apply {
        text = label
        isAllCaps = false
        textSize = 15f
        typeface = Typeface.DEFAULT_BOLD
        setTextColor(if (primary) BG else ACCENT)
        background = GradientDrawable().apply {
            cornerRadius = dp(12).toFloat()
            if (primary) setColor(ACCENT) else setStroke(dp(1), ACCENT)
        }
        stateListAnimator = null
        layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(50)).apply { topMargin = dp(14) }
        setOnClickListener(onClick)
    }

    companion object {
        private const val REQUEST_PERMISSIONS = 7
        private val BG = Color.parseColor("#0a0a0a")
        private val CARD = Color.parseColor("#161618")
        private val BORDER = Color.parseColor("#26262a")
        private val ACCENT = Color.parseColor("#2dd4bf")
        private val MUTED = Color.parseColor("#a1a1aa")
        private val WARN = Color.parseColor("#fbbf24")
    }
}
