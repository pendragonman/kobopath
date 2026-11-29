package app.kobopath

// Decides which SMS are bank alerts. Only these ever leave the phone:
// one-time passwords, codes and personal messages are never sent.
object BankSms {
    private val money = Regex("""(NGN|₦|\bN)\s?\d[\d,]*(\.\d{1,2})?|\b(amt|amount)\s*[:=]?\s*\d""", RegexOption.IGNORE_CASE)
    private val movement = Regex(
        """\b(debit|credit|debited|credited|dr|cr|txn|transaction|transfer|withdrawal|deposit|purchase|received|sent)\b""",
        RegexOption.IGNORE_CASE,
    )
    private val account = Regex("""\b(acct|a/c|account|bal|balance|avail|desc|narration|ref)\b""", RegexOption.IGNORE_CASE)
    private val secret = Regex(
        """\b(otp|one[- ]?time|token|verification|verify|password|passcode|pin|code is|cvv)\b""",
        RegexOption.IGNORE_CASE,
    )

    fun looksLikeAlert(sender: String?, body: String): Boolean {
        if (body.length < 20 || secret.containsMatchIn(body)) return false
        // Banks send from a name ("GTBank", "Moniepoint"), not a phone number.
        val named = sender?.any { it.isLetter() } == true
        val strong = money.containsMatchIn(body) && movement.containsMatchIn(body) && account.containsMatchIn(body)
        return strong && (named || sender.isNullOrBlank())
    }
}
