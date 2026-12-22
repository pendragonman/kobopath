package app.kobopath

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.PowerManager
import androidx.core.app.NotificationManagerCompat
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.NetworkType
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.TimeUnit

// Tells KoboPath this phone is connected (and what it's allowed to read), so
// the website can show it. Runs on connect, when the app is opened, and
// twice a day in the background.
object CheckIn {
    fun status(context: Context): JSONObject {
        val sms = context.checkSelfPermission(Manifest.permission.RECEIVE_SMS) == PackageManager.PERMISSION_GRANTED
        val notifications = NotificationManagerCompat.getEnabledListenerPackages(context).contains(context.packageName)
        return JSONObject()
            .put("model", "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}".take(60))
            .put("appVersion", BuildConfig.VERSION_NAME)
            .put("smsAllowed", sms)
            .put("notificationsAllowed", notifications)
            .put("batteryFree", context.getSystemService(PowerManager::class.java).isIgnoringBatteryOptimizations(context.packageName))
    }

    // Returns the HTTP status, or -1 when offline.
    fun post(store: Store, path: String, body: JSONObject): Int {
        if (!store.connected) return -1
        return try {
            val connection = URL(store.api + path).openConnection() as HttpURLConnection
            try {
                connection.requestMethod = "POST"
                connection.connectTimeout = 10_000
                connection.readTimeout = 15_000
                connection.doOutput = true
                connection.setRequestProperty("Content-Type", "application/json")
                connection.setRequestProperty("Authorization", "Bearer " + store.token)
                connection.outputStream.use { it.write(body.toString().toByteArray()) }
                connection.responseCode
            } finally {
                connection.disconnect()
            }
        } catch (e: Exception) {
            -1
        }
    }

    // Checks in now, off the main thread. onGone runs if KoboPath says this
    // phone is no longer connected.
    fun now(context: Context, onGone: (() -> Unit)? = null) {
        val app = context.applicationContext
        Thread {
            val store = Store(app)
            if (post(store, "/inbound/device/hello", status(app)) == 401) {
                store.disconnect()
                onGone?.invoke()
            }
        }.start()
    }

    // Tells KoboPath the phone was disconnected here, then forgets the key.
    fun bye(context: Context, done: () -> Unit) {
        val app = context.applicationContext
        Thread {
            val store = Store(app)
            post(store, "/inbound/device/bye", JSONObject())
            store.disconnect()
            done()
        }.start()
    }

    fun schedule(context: Context) {
        val request = PeriodicWorkRequestBuilder<CheckInWorker>(12, TimeUnit.HOURS)
            .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
            .build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork("check-in", ExistingPeriodicWorkPolicy.KEEP, request)
    }
}

class CheckInWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val store = Store(applicationContext)
        if (!store.connected) return@withContext Result.success()
        when (CheckIn.post(store, "/inbound/device/hello", CheckIn.status(applicationContext))) {
            401 -> {
                store.disconnect()
                Notify.show(
                    applicationContext, 2, "KoboPath disconnected",
                    "Open KoboPath → Bank alerts → Connect the app to start adding bank alerts again.",
                )
                Result.success()
            }
            -1 -> Result.retry()
            else -> Result.success()
        }
    }
}
