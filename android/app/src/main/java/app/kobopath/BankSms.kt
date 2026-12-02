package app.kobopath

// Decides which SMS are bank alerts. Only these ever leave the phone:
// one-time passwords, codes and personal messages are never sent.
object BankSms {
    private val money = Regex("""(NGN|₦|\bN)\s?\d[\d,]*(\.\d{1,2})?|\b(amt|amount)\s*[:=]?\s*\d""", RegexOption.IGNORE_CASE)
    private val movement = Regex(
        """\b(debit|credit|debited|credited|dr|cr|txn|transaction|transfer|transferred|withdrawal|deposit|purchase|received|sent|paid|payment)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val account = Regex("""\b(acct|a/c|account|bal|balance|avail|desc|narration|ref)\b""", RegexOption.IGNORE_CASE)
    private val secret = Regex(
        """\b(otp|one[- ]?time|token|verification|verify|password|passcode|pin|code is|cvv)\b""",
        RegexOption.IGNORE_CASE,
    )

    // Bank and wallet app names, to recognise their notifications.
    private val bankApps = listOf(
        "opay", "palmpay", "moniepoint", "kuda", "gtbank", "gtworld", "guaranty", "access", "zenith", "firstbank",
        "firstmobile", "uba", "fidelity", "fcmb", "sterling", "unionbank", "wema", "alat", "stanbic", "ecobank",
        "polaris", "keystone", "providus", "jaiz", "globus", "titan", "premiumtrust", "optimus", "parallex",
        "vbank", "vfd", "carbon", "fairmoney", "paga", "9psb", "momo", "smartcash", "chipper", "sparkle", "rubies",
    )

    private fun squash(value: String) = value.lowercase().filter { it.isLetterOrDigit() }

    fun isBankApp(appName: String?, packageName: String): Boolean {
        val name = squash(appName ?: "")
        val pkg = squash(packageName)
        return bankApps.any { name.contains(it) || pkg.contains(it) }
    }

    // Coupons, bonuses, cashback and other promotions are not payments.
    private val promo = Regex(
        """\b(coupons?|bonus(es)?|cash ?back|rewards?|vouchers?|promo(tion)?s?|offers?|discounts?|giveaways?|points|win|won|congratulations|referral|spin)\b""",
        RegexOption.IGNORE_CASE,
    )

    // A bank app's notification counts only if it's a real debit or credit:
    // an amount, a money-movement word, and no promotion.
    fun looksLikeAppAlert(body: String): Boolean =
        body.length >= 15 && !secret.containsMatchIn(body) && !promo.containsMatchIn(body) &&
            money.containsMatchIn(body) && movement.containsMatchIn(body)

    fun looksLikeAlert(sender: String?, body: String): Boolean {
        if (body.length < 20 || secret.containsMatchIn(body)) return false
        if (promo.containsMatchIn(body) && !account.containsMatchIn(body)) return false
        // Banks send from a name ("GTBank", "Moniepoint"), not a phone number.
        val named = sender?.any { it.isLetter() } == true
        val strong = money.containsMatchIn(body) && movement.containsMatchIn(body) && account.containsMatchIn(body)
        return strong && (named || sender.isNullOrBlank())
    }
}
