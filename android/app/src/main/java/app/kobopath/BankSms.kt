package app.kobopath

// Decides which SMS and app notifications are bank alerts. Only these ever
// leave the phone: one-time passwords, codes and personal messages are never
// sent.
object BankSms {
    private fun words(pattern: String) = Regex("""\b($pattern)\b""", RegexOption.IGNORE_CASE)

    private val money = Regex(
        """(NGN|₦|\bN)\s?\d[\d,]*(\.\d{1,2})?|\b(amt|amount)\s*[:=]?\s*\d|\d[\d,]*(\.\d{1,2})?\s?naira\b""",
        RegexOption.IGNORE_CASE,
    )
    private val movement = words(
        "debit|credit|debited|credited|dr|cr|txn|transaction|transfer|transferred|withdrawal|withdrew|withdrawn|deposit|" +
            "deposited|purchase|purchased|bought|spent|charged|received|sent|paid|payment|money in|money out|added to your|" +
            "you[’']ve got|you have got|reversed|reversal|refund|refunded",
    )
    private val account = words("acct|a/c|account|bal|balance|avail|desc|narration|ref")
    private val secret = words("otp|one[- ]?time|token|verification|verify|password|passcode|pin|code is|cvv")

    // Coupons, giveaways and other promotions are not payments.
    private val promo = words("coupons?|vouchers?|promo(tion)?s?|offers?|discounts?|giveaways?|win|won|congratulations|spin")
    private val perks = words("cash ?back|bonus(es)?|rewards?|points|referral|earn(ed)?")

    // "Never share your PIN or OTP with anyone." is a warning, not a code.
    private val warning = Regex(
        """\b(never|don[’']?t|do not)\b[^\n]*\b(share|disclose|reveal|give)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val code = Regex("""(?<!\d)\d{4,8}(?!\d)|(?<!\d)\d{3}[- ]\d{3}(?!\d)""")

    // Numbers to call or dial (0700…, 01-2802500, *966*911#) aren't codes.
    private val phoneNumber = Regex("""\*\d[\d*]*#|(?<!\d)(\+?234|0)[\d -]{8,13}\d(?!\d)|(?<!\d)0\d{1,2}-\d{7}(?!\d)""")

    // A line with a number in it may hold the code itself.
    private fun isWarning(line: String) = warning.containsMatchIn(line) && !code.containsMatchIn(line.replace(phoneNumber, " "))
    private val electricity = words("electricity|meter|prepaid|kwh|units|disco|[a-z]{2,5}edc")
    private val meterToken = Regex("""\d(?:[ -]?\d){7,}""")

    // Bank and wallet app names, to recognise their notifications.
    private val bankApps = listOf(
        "opay", "palmpay", "moniepoint", "kuda", "gtbank", "gtworld", "gtco", "guaranty", "accessbank", "accessmore",
        "zenith", "firstbank", "firstmobile", "uba", "fidelity", "fcmb", "sterling", "unionbank", "wema", "alat",
        "stanbic", "ecobank", "polaris", "keystone", "providus", "jaiz", "globus", "titan", "premiumtrust", "optimus",
        "parallex", "suntrust", "lotusbank", "tajbank", "signaturebank", "vbank", "vfd", "carbon", "fairmoney", "paga",
        "9psb", "momo", "smartcash", "chipper", "sparkle", "rubies", "hopepsb", "moneymaster", "renmoney",
    )

    private fun squash(value: String) = value.lowercase().filter { it.isLetterOrDigit() }

    fun isBankApp(appName: String?, packageName: String): Boolean {
        val name = squash(appName ?: "")
        val pkg = squash(packageName)
        return bankApps.any { name.contains(it) || pkg.contains(it) }
    }

    // Is a message from a bank, going by the sender's name? Stricter than for
    // apps, because a contact's name can contain a bank's ("Mubarak" has "uba").
    private val notSenders = setOf("momo", "sparkle", "titan", "carbon", "rubies", "paga", "globus")
    private val bankSenders = bankApps.filter { it !in notSenders } + listOf("gtb", "fbn", "fbnmobile", "firstbk", "stanbicibtc")

    fun isBankSender(sender: String?): Boolean {
        val name = sender.orEmpty()
        if (name.none { it.isLetter() }) return false
        val whole = squash(name)
        val words = name.split(Regex("""[^\p{L}\p{N}]+""")).map { squash(it) }
        return bankSenders.any { bank -> bank in words || whole == bank || (bank.length >= 4 && whole.startsWith(bank)) || whole.startsWith("${bank}bank") }
    }

    // The same message seen two ways (SMS inbox, Messages notification) has
    // the same key, whatever the spacing.
    fun key(body: String) = squash(body).take(300)

    fun mentionsMoney(body: String) = money.containsMatchIn(body)

    private val lineBreaks = Regex("""\n+|(?<=[.!?])\s+|\s+(?=and (?:you )?(?:have )?earned\b)""", RegexOption.IGNORE_CASE)
    private fun lines(body: String) = body.split(lineBreaks).filter { it.isNotBlank() }

    // What to do with a bank app's notification: the text to send, or why it
    // was left alone (shown on the app's screen, never the message itself).
    data class Verdict(val send: String?, val why: String)

    fun appAlert(raw: String): Verdict {
        val body = raw.trim()
        if (body.length < 15) return Verdict(null, "no payment in it")
        if (body.contains("sensitive notification content hidden", ignoreCase = true)) {
            return Verdict(null, "Android hid the message")
        }

        val kept = lines(body).filterNot { isWarning(it) }
        // An electricity token isn't a login code, but it isn't needed either.
        val power = electricity.containsMatchIn(body)
        val checked = kept.map { if (power) it.replace(meterToken, "****").replace(Regex("""\btoken\b""", RegexOption.IGNORE_CASE), "units") else it }
        if (checked.any { secret.containsMatchIn(it) }) return Verdict(null, "it has a code or password")

        if (promo.containsMatchIn(body)) return Verdict(null, "a promotion")
        val payment = checked.filterNot { perks.containsMatchIn(it) }
        if (payment.isEmpty()) return Verdict(null, "a promotion")
        // "Bonus received" as the heading: all of it is about the bonus.
        val heading = lines(body.lines().first())
        if (heading.any { perks.containsMatchIn(it) } && heading.none { !perks.containsMatchIn(it) && movement.containsMatchIn(it) }) {
            return Verdict(null, "a promotion")
        }
        if (payment.none { money.containsMatchIn(it) }) return Verdict(null, "no amount in it")
        if (payment.none { movement.containsMatchIn(it) }) return Verdict(null, "no payment in it")
        return Verdict(payment.joinToString("\n"), "sent")
    }

    // What to do with an SMS (or a Google Messages chat), and why.
    fun smsAlert(sender: String?, body: String): Verdict {
        if (body.length < 20) return Verdict(null, "too short to be an alert")
        if (lines(body).any { !isWarning(it) && secret.containsMatchIn(it) }) return Verdict(null, "it has a code or password")
        val hasAccount = account.containsMatchIn(body)
        if ((promo.containsMatchIn(body) || perks.containsMatchIn(body)) && !hasAccount) return Verdict(null, "a promotion")
        if (!money.containsMatchIn(body)) return Verdict(null, "no amount in it")
        if (!movement.containsMatchIn(body)) return Verdict(null, "no payment in it")
        val bank = isBankSender(sender)
        // Banks send from a name ("GTBank", "Moniepoint"), not a phone number.
        if (!sender.isNullOrBlank() && sender.none { it.isLetter() }) return Verdict(null, "from a phone number, not a bank")
        if (!hasAccount && !bank) return Verdict(null, "doesn’t look like a bank alert")
        return Verdict(body, "sent")
    }

    fun looksLikeAlert(sender: String?, body: String) = smsAlert(sender, body).send != null
}
