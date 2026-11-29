package app.kobopath

import android.app.Notification
import android.content.pm.PackageManager
import android.provider.Telephony
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

// Reads notifications from bank and wallet apps (OPay, Moniepoint, Kuda…),
// for banks that alert in their app instead of by SMS. Notifications from
// any other app are ignored and never leave the phone.
class BankNotificationListener : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification) {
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
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString().orEmpty()
        val body = (extras.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: extras.getCharSequence(Notification.EXTRA_TEXT))
            ?.toString().orEmpty()
        val text = listOf(title, body).filter { it.isNotBlank() }.joinToString("\n").trim()
        if (!BankSms.looksLikeAppAlert(text)) return

        // The same notification is often posted again when it updates; the
        // server recognises repeats, so sending it twice is harmless.
        store.enqueue(listOf(Pending(text, appName ?: sbn.packageName, sbn.postTime, backfill = false, source = "notification")))
        SendWorker.schedule(this)
    }
}
