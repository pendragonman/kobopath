package app.kobopath

import android.app.Notification
import android.content.ComponentName
import android.content.pm.PackageManager
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import androidx.core.app.NotificationCompat
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

// Reads notifications from bank and wallet apps (OPay, Moniepoint, Kuda…),
// for banks that alert in their app instead of by SMS, and bank alerts that
// Google Messages receives as chats. Everything else is ignored and never
// leaves the phone.
class BankNotificationListener : NotificationListenerService() {

    // Connected (again): catch up on bank alerts still in the notification
    // shade that arrived while this wasn't running.
    override fun onListenerConnected() {
        val waiting = try {
            activeNotifications
        } catch (e: RuntimeException) {
            null
        } ?: return
        for (sbn in waiting.sortedBy { it.postTime }) read(sbn)
        if (Store(this).queued() > 0) Sender.now(this)
    }

    // Phones that save battery hard (Samsung, Tecno, Infinix, Xiaomi) stop
    // listeners; ask to be started again.
    override fun onListenerDisconnected() {
        try {
            requestRebind(ComponentName(this, BankNotificationListener::class.java))
        } catch (e: RuntimeException) {
            // turned off in Settings: nothing to restart
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification) = read(sbn)

    private fun messagingApps() =
        setOf(Telephony.Sms.getDefaultSmsPackage(this), "com.google.android.apps.messaging", "com.samsung.android.messaging")

    // Google Messages and Samsung Messages. A bank's SMS is read from the SMS
    // inbox; this only makes sure it was. A bank alert that came as a chat
    // (RCS) is not an SMS and is in no inbox, so it's read from here.
    private fun readMessages(notification: Notification, postTime: Long) {
        val style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(notification)
        val title = style?.conversationTitle?.toString()
            ?: notification.extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()
        val messages = style?.messages?.map { SmsInbox.Sms(it.person?.name?.toString() ?: title, it.text?.toString()?.trim().orEmpty(), it.timestamp) }
            ?: listOf(SmsInbox.Sms(title, notification.extras?.let { it.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: it.getCharSequence(Notification.EXTRA_TEXT) }?.toString()?.trim().orEmpty(), postTime))
        // Only senders named like a bank: everyone else's chats are left alone.
        val fromBanks = messages.filter { it.body.isNotEmpty() && BankSms.isBankSender(it.sender) }
        if (fromBanks.isEmpty()) return

        val app = applicationContext
        // A few seconds' wait, so an SMS has reached the inbox by then.
        later.schedule(Runnable {
            try {
                SmsInbox.catchUp(app)
                val inbox = SmsInbox.since(app, fromBanks.minOf { it.at } - 10 * 60_000L).map { BankSms.key(it.body) }
                val store = Store(app)
                // The notification can show a shortened message.
                val chats = fromBanks.filter { chat -> val key = BankSms.key(chat.body); inbox.none { it.startsWith(key.take(60)) } }
                if (chats.count { SmsInbox.handle(store, it) } > 0) {
                    SendWorker.schedule(app)
                    Sender.now(app)
                }
            } catch (e: RuntimeException) {
                // the hourly check looks again
            }
        }, 4, TimeUnit.SECONDS)
    }

    private fun read(sbn: StatusBarNotification) {
        val store = Store(this)
        if (!store.connected || sbn.packageName == packageName) return
        val notification = sbn.notification ?: return
        if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return
        if (sbn.packageName in messagingApps()) return readMessages(notification, sbn.postTime)

        val appName = try {
            packageManager.getApplicationLabel(packageManager.getApplicationInfo(sbn.packageName, 0)).toString()
        } catch (e: PackageManager.NameNotFoundException) {
            null
        }
        if (!BankSms.isBankApp(appName, sbn.packageName)) return

        val extras = notification.extras ?: return
        fun line(key: String) = extras.getCharSequence(key)?.toString()?.trim().orEmpty()
        val title = line(Notification.EXTRA_TITLE).ifEmpty { line(Notification.EXTRA_TITLE_BIG) }
        val body = line(Notification.EXTRA_BIG_TEXT).ifEmpty { line(Notification.EXTRA_TEXT) }
            .ifEmpty { extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.firstOrNull()?.toString()?.trim().orEmpty() }
        val text = listOf(title, body).filter { it.isNotEmpty() }.joinToString("\n")
        if (text.isEmpty()) return
        // Seen already: posted again unchanged, or read before a restart.
        if (!store.firstSight("${sbn.packageName}|${sbn.postTime}|${text.hashCode()}")) return

        val app = appName ?: sbn.packageName
        val verdict = BankSms.appAlert(text)
        store.addSeen(app, if (verdict.send == null) "Skipped: ${verdict.why}" else "Sent to KoboPath")
        if (verdict.send == null) return

        // The same notification is often posted again when it updates; the
        // server recognises repeats, so sending it twice is harmless.
        store.enqueue(listOf(Pending(verdict.send, app, sbn.postTime, backfill = false, source = "notification")))
        SendWorker.schedule(this)
        Sender.now(this)
    }

    private companion object {
        val later = Executors.newSingleThreadScheduledExecutor()
    }
}
