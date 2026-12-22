package app.kobopath

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.provider.Telephony
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.util.concurrent.TimeUnit

// Every way an SMS reaches KoboPath ends here: as it arrives (SmsReceiver),
// when Messages shows a notification, and when the inbox is checked for
// anything missed while the phone had put the app to sleep. Which app is the
// default for SMS doesn't matter: they all share one inbox.
object SmsInbox {
    private const val MINUTE = 60_000L
    private const val FIRST_LOOK = 24 * 60 * MINUTE

    data class Sms(val sender: String?, val body: String, val at: Long)

    fun canRead(context: Context) =
        context.checkSelfPermission(Manifest.permission.READ_SMS) == PackageManager.PERMISSION_GRANTED

    // Messages received since a moment, oldest first.
    fun since(context: Context, from: Long): List<Sms> {
        if (!canRead(context)) return emptyList()
        val found = mutableListOf<Sms>()
        try {
            context.contentResolver.query(
                Telephony.Sms.Inbox.CONTENT_URI,
                arrayOf(Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE),
                "${Telephony.Sms.DATE} >= ?",
                arrayOf(from.toString()),
                "${Telephony.Sms.DATE} ASC",
            )?.use { cursor ->
                while (cursor.moveToNext()) {
                    found += Sms(cursor.getString(0), cursor.getString(1)?.trim() ?: continue, cursor.getLong(2))
                }
            }
        } catch (e: RuntimeException) {
            // permission taken away, or the inbox isn't available right now
        }
        return found
    }

    // Queues the message if it's a bank alert that hasn't been handled yet.
    // Notes what happened for the "Bank messages seen" list.
    fun handle(store: Store, sms: Sms): Boolean {
        val verdict = BankSms.smsAlert(sms.sender, sms.body)
        val worthNoting = verdict.send != null || BankSms.isBankSender(sms.sender) || BankSms.mentionsMoney(sms.body)
        if (!worthNoting) return false
        if (!store.firstSight("sms|" + BankSms.key(sms.body).hashCode())) return false
        val from = sms.sender?.ifBlank { null } ?: "SMS"
        store.addSeen(from, if (verdict.send == null) "Skipped: ${verdict.why}" else "Sent to KoboPath", sms.at)
        if (verdict.send == null) return false
        store.enqueue(listOf(Pending(verdict.send, sms.sender?.ifBlank { null }, sms.at, backfill = false)))
        return true
    }

    // Looks through what arrived since the last look. Repeats are harmless:
    // they are skipped here, and KoboPath recognises them too.
    fun catchUp(context: Context): Int = synchronized(this) {
        val store = Store(context)
        if (!store.connected || !canRead(context)) return 0
        val now = System.currentTimeMillis()
        val from = if (store.smsReadTo > 0) store.smsReadTo - 10 * MINUTE else now - FIRST_LOOK
        val added = since(context, from).count { handle(store, it) }
        store.smsReadTo = now
        if (added > 0) {
            SendWorker.schedule(context)
            Sender.now(context)
        }
        return added
    }

    fun schedule(context: Context) {
        val request = PeriodicWorkRequestBuilder<CatchUpWorker>(1, TimeUnit.HOURS).build()
        WorkManager.getInstance(context).enqueueUniquePeriodicWork("sms-catch-up", ExistingPeriodicWorkPolicy.KEEP, request)
    }
}

class CatchUpWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        SmsInbox.catchUp(applicationContext)
        Result.success()
    }
}
