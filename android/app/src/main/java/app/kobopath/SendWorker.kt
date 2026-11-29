package app.kobopath

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.NumberFormat
import java.util.Locale

// Sends queued bank SMS to KoboPath in small batches. WorkManager waits for a
// connection and retries with backoff, so messages received offline are
// added later instead of being lost.
class SendWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val store = Store(applicationContext)
        if (!store.connected) return@withContext Result.success()
        var added = 0
        var already = 0
        var backfillRun = false

        while (true) {
            val batch = store.peek(BATCH)
            if (batch.isEmpty()) break
            backfillRun = backfillRun || batch.any { it.backfill }
            val response = try {
                post(store, batch)
            } catch (e: Exception) {
                return@withContext Result.retry()
            }
            when {
                response.first == 401 -> {
                    store.disconnect()
                    Notify.show(
                        applicationContext, 2, "KoboPath disconnected",
                        "Open KoboPath → Bank alerts → Connect the app to start adding bank SMS again.",
                    )
                    return@withContext Result.success()
                }
                response.first == 429 || response.first >= 500 -> return@withContext Result.retry()
                response.first >= 400 -> store.drop(batch.size) // a message the server won't take; skip it
                else -> {
                    val results = JSONObject(response.second).optJSONArray("results") ?: JSONArray()
                    for (i in 0 until results.length()) {
                        val r = results.getJSONObject(i)
                        val fresh = !r.optBoolean("repeat") && r.optString("status") == "imported"
                        if (fresh) {
                            added += 1
                            val line = describe(r)
                            store.lastAdded = line
                            if (!batch[i].backfill) Notify.show(applicationContext, line.hashCode(), "Added to KoboPath", line)
                        } else if (r.optString("status") == "duplicate" || r.optBoolean("repeat")) {
                            already += 1
                        }
                    }
                    store.drop(batch.size)
                }
            }
        }

        if (backfillRun) {
            val text = buildString {
                append(if (added == 1) "1 transaction added" else "$added transactions added")
                if (already > 0) append(" · $already already in KoboPath")
            }
            Notify.show(applicationContext, 3, "Bank SMS imported", text)
        }
        Result.success()
    }

    private fun post(store: Store, batch: List<Pending>): Pair<Int, String> {
        val body = JSONObject().put(
            "messages",
            JSONArray(
                batch.map {
                    JSONObject().put("text", it.text.take(2000)).put("receivedAt", it.receivedAt).put("source", it.source).apply {
                        if (!it.sender.isNullOrBlank()) put("sender", it.sender.take(40))
                    }
                },
            ),
        )
        val connection = URL(store.api + "/inbound/sms").openConnection() as HttpURLConnection
        try {
            connection.requestMethod = "POST"
            connection.connectTimeout = 15_000
            connection.readTimeout = 55_000
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setRequestProperty("Authorization", "Bearer " + store.token)
            connection.outputStream.use { it.write(body.toString().toByteArray()) }
            val code = connection.responseCode
            val text = (if (code < 400) connection.inputStream else connection.errorStream)?.bufferedReader()?.use { it.readText() } ?: ""
            return code to text
        } finally {
            connection.disconnect()
        }
    }

    private fun describe(r: JSONObject): String {
        val amount = r.optDouble("amount", Double.NaN)
        val money = if (amount.isNaN()) "" else "₦" + NumberFormat.getNumberInstance(Locale.US).apply {
            minimumFractionDigits = 2
            maximumFractionDigits = 2
        }.format(amount)
        val sign = if (r.optString("type") == "INCOME") "+" else "−"
        val what = r.optString("description").ifBlank { "Bank transaction" }
        val account = if (r.isNull("account")) "" else r.optString("account")
        val where = when {
            account.isBlank() -> ""
            r.optBoolean("newAccount") -> " · new $account account"
            else -> " · $account"
        }
        return (if (money.isEmpty()) what else "$sign$money · $what") + where
    }

    companion object {
        private const val BATCH = 10

        fun schedule(context: Context) {
            val request = OneTimeWorkRequestBuilder<SendWorker>()
                .setConstraints(Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED).build())
                .build()
            WorkManager.getInstance(context).enqueueUniqueWork("send-sms", ExistingWorkPolicy.APPEND_OR_REPLACE, request)
        }
    }
}
