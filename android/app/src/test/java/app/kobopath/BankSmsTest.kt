package app.kobopath

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BankSmsTest {
    private fun sent(text: String) = BankSms.appAlert(text).send

    @Test
    fun paymentsAreSent() {
        for (text in listOf(
            "Transfer Successful\nYour transfer of ₦2,000.00 to TOLU ADEBAYO was successful.",
            "Transfer Successful\nYou have sent ₦2,000.00 to TOLU ADEBAYO. You earned ₦10 cashback.",
            "You sent ₦2,000.00 to TOLU ADEBAYO and earned ₦10 cashback",
            "Payment Successful\nYou paid ₦1,000.00 for MTN Airtime. Bonus: ₦20",
            "Money In\nYou've got ₦5,000.00 from ADA OKAFOR",
            "ADA OKAFOR has sent you ₦5,000.00.",
            "Debit Alert\nNGN5,000.00 was debited from your account. Never share your PIN or OTP with anyone.",
            "Card Payment\nYou spent ₦4,500.00 at SHOPRITE LEKKI",
            "Withdrawal\nYou withdrew ₦10,000 at a POS",
            "Debit\n5,000.00 naira sent to JOHN OBI",
        )) assertTrue(text, sent(text) != null)
    }

    @Test
    fun codesNeverLeaveThePhone() {
        for (text in listOf(
            "Your OTP is 482910 for a transfer of NGN5,000.00. Do not share.",
            "Payment of NGN5,000.00 to JUMIA.\nDo not share this OTP 482910 with anyone.",
            "Use token 482910 to complete your payment of ₦5,000",
            "Transfer of ₦5,000\nYour verification code is 4829",
        )) assertNull(text, sent(text))
        assertFalse(BankSms.looksLikeAlert("GTBank", "Acct ***123: do not share OTP 482910 for your NGN5,000 debit transaction"))
    }

    @Test
    fun electricityTokenIsRemoved() {
        val text = sent("Electricity\nPayment of ₦3,000.00 successful. Token: 1234-5678-9012-3456")
        assertTrue(text != null && "1234" !in text && "3,000.00" in text)
    }

    @Test
    fun promotionsAreSkipped() {
        for (text in listOf(
            "Get ₦500 bonus coupon when you make a transfer today!",
            "Win up to ₦1,000,000! Make a payment and spin.",
            "Voucher Received\n₦200 has been credited to you",
            "Bonus Received\n₦200 has been credited to your account",
            "You received ₦50 cashback from OPay",
        )) assertNull(text, sent(text))
    }

    @Test
    fun saysWhyItWasSkipped() {
        assertEquals("Android hid the message", BankSms.appAlert("OPay\nSensitive notification content hidden").why)
        assertEquals("no amount in it", BankSms.appAlert("Your transaction receipt is ready").why)
    }

    @Test
    fun bankAppsAreRecognised() {
        assertTrue(BankSms.isBankApp("OPay", "team.opay.pay"))
        assertTrue(BankSms.isBankApp("AccessMore", "com.accessbank.accessmore"))
        assertFalse(BankSms.isBankApp("Accessibility", "com.samsung.accessibility"))
        assertFalse(BankSms.isBankApp("WhatsApp", "com.whatsapp"))
    }

    @Test
    fun bankSmsStillCount() {
        assertTrue(BankSms.looksLikeAlert("GTBank", "Acct: ****1234\nAmt: NGN5,000.00 DR\nDesc: POS SHOPRITE\nAvail Bal: NGN11,294.88"))
        assertTrue(BankSms.looksLikeAlert("GTBank", "Acct: ****1234\nAmt: NGN5,000.00 DR\nAvail Bal: NGN11,294.88\nNever disclose your PIN."))
        assertFalse(BankSms.looksLikeAlert("+2348030000000", "I sent NGN5,000 to your account"))
    }

    @Test
    fun bankSmsIsSent() {
        for ((sender, text) in listOf(
            "GTBank" to "Acct: ******1234\nAmt: NGN5,000.00 DR\nDesc: TRF TO TOLU\nAvail Bal: NGN20,000.00",
            "UBA" to "Txn: Debit\nAc: 2XX..45X\nAmt: NGN 1,000.00\nDes: POS PURCHASE\nBal: NGN 4,000.00",
            "ZENITHBANK" to "Acct:221****123 DR Amt:500.00 Bal:3,500.00 To block your account dial *966*911#",
            "FirstBank" to "Your account has been credited with N7,000. Never share your PIN or OTP, call 07001234567",
            "Moniepoint" to "You received N2,500.00 from ADA OKAFOR",
        )) assertEquals(text, "sent", BankSms.smsAlert(sender, text).why)
    }

    @Test
    fun otherSmsStaysOnThePhone() {
        for ((sender, text) in listOf(
            "+2348012345678" to "I sent NGN5,000 to your account, please check your balance",
            "GTBank" to "Your OTP is 482910 for NGN5,000.00 debit on acct ***123",
            "GTBank" to "Do not share OTP 482-910 for your NGN5,000 debit on acct ***123",
            "MTN" to "You have received N500 bonus airtime, enjoy!",
        )) assertNull(text, BankSms.smsAlert(sender, text).send)
    }

    @Test
    fun contactsAreNotBanks() {
        for (bank in listOf("GTBank", "UBA", "First Bank", "OPay", "Zenith Bank", "Kuda MFB", "ACCESSBANK", "FBNMobile", "Moniepoint"))
            assertTrue(bank, BankSms.isBankSender(bank))
        for (person in listOf("Mubarak", "Momo", "Sparkle", "Tolu Adebayo", "+2348012345678", "", null))
            assertFalse("$person", BankSms.isBankSender(person))
    }
}
