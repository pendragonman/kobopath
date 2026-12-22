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

// A bank message or notification that was looked at, and what happened to it. Only
// the sender's name and the outcome are kept, never the message.
data class Seen(val at: Long, val app: String, val outcome: String)

// Connection details and the queue of alerts waiting to be sent. The SMS
// reader, the notification reader and the sender each have their own Store,
// so the queue is guarded by one lock shared by all of them.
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

    // How far the SMS inbox has been read.
    var smsReadTo: Long
        get() = prefs.getLong("smsReadTo", 0)
        set(value) = prefs.edit().putLong("smsReadTo", value).apply()

    val connected: Boolean get() = !token.isNullOrBlank() && !api.isNullOrBlank()

    fun disconnect() {
        prefs.edit().remove("token").remove("api").remove("name").remove("queue").remove("seen").remove("smsReadTo").apply()
    }

    fun enqueue(items: List<Pending>): Unit = synchronized(LOCK) {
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
        // commit, not apply: Android may stop the app right after this.
        prefs.edit().putString("queue", queue.toString()).commit()
    }

    fun peek(max: Int): List<Pending> = synchronized(LOCK) {
        val queue = readQueue()
        (0 until minOf(max, queue.length())).map { i ->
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

    fun drop(count: Int): Unit = synchronized(LOCK) {
        val queue = readQueue()
        val rest = JSONArray()
        for (i in count until queue.length()) rest.put(queue.get(i))
        prefs.edit().putString("queue", rest.toString()).commit()
    }

    fun queued(): Int = synchronized(LOCK) { readQueue().length() }

    // Messages already dealt with, so catching up after a restart doesn't
    // send them again. Returns false if this one was handled before.
    fun firstSight(id: String): Boolean = synchronized(LOCK) {
        val known = prefs.getString("handled", "").orEmpty().split("\n").filter { it.isNotEmpty() }
        if (id in known) return@synchronized false
        prefs.edit().putString("handled", (known + id).takeLast(300).joinToString("\n")).commit()
        true
    }

    fun addSeen(app: String, outcome: String, at: Long = System.currentTimeMillis()): Unit = synchronized(LOCK) {
        val list = JSONArray()
        list.put(JSONObject().put("at", at).put("app", app).put("outcome", outcome))
        val old = readArray("seen")
        for (i in 0 until minOf(old.length(), 7)) list.put(old.get(i))
        prefs.edit().putString("seen", list.toString()).apply()
    }

    fun seen(): List<Seen> = synchronized(LOCK) {
        val list = readArray("seen")
        (0 until list.length()).map { i ->
            val o = list.getJSONObject(i)
            Seen(o.getLong("at"), o.getString("app"), o.getString("outcome"))
        }
    }

    private fun readQueue(): JSONArray = readArray("queue")

    private fun readArray(key: String): JSONArray =
        try {
            JSONArray(prefs.getString(key, "[]"))
        } catch (e: Exception) {
            JSONArray()
        }

    private companion object {
        val LOCK = Any()
    }
}
