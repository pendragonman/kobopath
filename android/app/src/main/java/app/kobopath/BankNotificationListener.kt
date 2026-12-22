package app.kobopath

import android.app.Notification
import android.content.ComponentName
import android.content.pm.PackageManager
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

// Reads notifications from bank and wallet apps (OPay, Moniepoint, Kuda…),
// for banks that alert in their app instead of by SMS. Notifications from
// any other app are ignored and never leave the phone.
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

    private fun read(sbn: StatusBarNotification) {
        val store = Store(this)
        if (!store.connected || sbn.packageName == packageName) return
        // The SMS app's notifications are already covered by the SMS reader.
        if (sbn.packageName == Telephony.Sms.getDefaultSmsPackage(this)) return

        val notification = sbn.notification ?: return
        if (notification.flags and Notification.FLAG_GROUP_SUMMARY != 0) return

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
}
