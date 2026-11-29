package app.kobopath

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

data class Pending(
    val text: String,
    val sender: String?,
    val receivedAt: Long,
    val backfill: Boolean,
    val source: String = "sms",
)

// Connection details and the queue of SMS waiting to be sent.
class Store(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences("kobopath", Context.MODE_PRIVATE)

    var token: String?
        get() = prefs.getString("token", null)
        set(value) = prefs.edit().putString("token", value).apply()
    var api: String?
        get() = prefs.getString("api", null)
        set(value) = prefs.edit().putString("api", value).apply()
    var name: String?
        get() = prefs.getString("name", null)
        set(value) = prefs.edit().putString("name", value).apply()
    var lastAdded: String?
        get() = prefs.getString("lastAdded", null)
        set(value) = prefs.edit().putString("lastAdded", value).apply()

    val connected: Boolean get() = !token.isNullOrBlank() && !api.isNullOrBlank()

    fun disconnect() {
        prefs.edit().remove("token").remove("api").remove("name").remove("queue").apply()
    }

    @Synchronized
    fun enqueue(items: List<Pending>) {
        val queue = readQueue()
        for (item in items) {
            queue.put(
                JSONObject()
                    .put("text", item.text)
                    .put("sender", item.sender ?: "")
                    .put("receivedAt", item.receivedAt)
                    .put("backfill", item.backfill)
                    .put("source", item.source),
            )
        }
        prefs.edit().putString("queue", queue.toString()).apply()
    }

    @Synchronized
    fun peek(max: Int): List<Pending> {
        val queue = readQueue()
        return (0 until minOf(max, queue.length())).map { i ->
            val o = queue.getJSONObject(i)
            Pending(
                o.getString("text"),
                o.optString("sender").ifBlank { null },
                o.getLong("receivedAt"),
                o.optBoolean("backfill"),
                o.optString("source").ifBlank { "sms" },
            )
        }
    }

    @Synchronized
    fun drop(count: Int) {
        val queue = readQueue()
        val rest = JSONArray()
        for (i in count until queue.length()) rest.put(queue.get(i))
        prefs.edit().putString("queue", rest.toString()).apply()
    }

    @Synchronized
    fun queued(): Int = readQueue().length()

    private fun readQueue(): JSONArray =
        try {
            JSONArray(prefs.getString("queue", "[]"))
        } catch (e: Exception) {
            JSONArray()
        }
}
