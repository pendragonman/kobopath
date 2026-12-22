package app.kobopath

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.provider.Telephony

// Runs when an SMS arrives, even if the app is closed. Bank alerts are queued
// and sent; everything else is ignored and never leaves the phone.
class SmsReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Telephony.Sms.Intents.SMS_RECEIVED_ACTION) return
        val store = Store(context)
        if (!store.connected) return

        // A long SMS arrives in parts; join them per sender.
        val parts = Telephony.Sms.Intents.getMessagesFromIntent(intent) ?: return
        val bySender = linkedMapOf<String, StringBuilder>()
        var time = System.currentTimeMillis()
        for (part in parts) {
            if (part == null) continue
            bySender.getOrPut(part.displayOriginatingAddress ?: "") { StringBuilder() }.append(part.displayMessageBody ?: "")
            time = part.timestampMillis
        }

        val alerts = bySender.mapNotNull { (sender, body) ->
            val text = body.toString().trim()
            if (BankSms.looksLikeAlert(sender, text)) Pending(text, sender.ifBlank { null }, time, backfill = false) else null
        }
        if (alerts.isEmpty()) return
        store.enqueue(alerts)
        SendWorker.schedule(context)
        // Send now too. Android gives a receiver about 10 seconds; if it takes
        // longer, the job above finishes it.
        Sender.now(context)
    }
}
