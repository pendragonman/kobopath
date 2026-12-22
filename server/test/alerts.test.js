import test from "node:test";
import assert from "node:assert/strict";
import { notAPayment, parseAlert, withoutExtras } from "../src/lib/alerts.js";

// What a bank app's notification becomes: "EXPENSE 2000 To TOLU", or null.
function read(text) {
  if (notAPayment({ source: "notification", text })) return null;
  const parsed = parseAlert({ text: withoutExtras(text), subject: "OPay" });
  if (!parsed.ok) return null;
  const { type, amount, description } = parsed.transaction;
  return `${type} ${amount} ${description || "-"}`;
}

const payments = [
  ["Transfer Successful\nYour transfer of ₦2,000.00 to TOLU ADEBAYO was successful.", "EXPENSE 2000 To TOLU ADEBAYO"],
  ["Transfer Successful\nYou have sent ₦2,000.00 to TOLU ADEBAYO. You earned ₦10 cashback.", "EXPENSE 2000 To TOLU ADEBAYO"],
  ["You sent ₦2,000.00 to TOLU ADEBAYO and earned ₦10 cashback", "EXPENSE 2000 To TOLU ADEBAYO"],
  ["Payment Successful\nYou paid ₦1,000.00 for MTN Airtime. Bonus: ₦20", "EXPENSE 1000 MTN Airtime"],
  ["Money In\nYou've got ₦5,000.00 from ADA OKAFOR", "INCOME 5000 From ADA OKAFOR"],
  ["ADA OKAFOR has sent you ₦5,000.00.", "INCOME 5000 From ADA OKAFOR"],
  ["Debit Alert\nNGN5,000.00 was debited from your account. Never share your PIN or OTP with anyone.", "EXPENSE 5000 -"],
  ["Electricity\nPayment of ₦3,000.00 successful. Token: ****", "EXPENSE 3000 -"],
  ["Card Payment\nYou spent ₦4,500.00 at SHOPRITE LEKKI", "EXPENSE 4500 SHOPRITE LEKKI"],
  ["Credit\n₦20,000 has been added to your account by JOHN", "INCOME 20000 -"],
  ["Withdrawal\nYou withdrew ₦10,000 at a POS", "EXPENSE 10000 a POS"],
  ["Debit\n5,000.00 naira sent to JOHN OBI", "EXPENSE 5000 To JOHN OBI"],
  ["Transaction Alert\n-₦700.00 Food vendor payment", "EXPENSE 700 -"],
  ["Transfer Reversed\nYour failed transfer of ₦2,000 has been reversed", "INCOME 2000 -"],
  ["Your transfer request of ₦2,000 to TOLU was successful", "EXPENSE 2000 To TOLU"],
];
for (const [text, expected] of payments) {
  test(`payment: ${text.replace(/\n/g, " / ")}`, () => assert.equal(read(text), expected));
}

const others = [
  "Get ₦500 bonus coupon when you make a transfer today!",
  "Win up to ₦1,000,000! Make a payment and spin.",
  "You have received a ₦200 coupon. Use it now",
  "Voucher Received\n₦200 has been credited to you",
  "Bonus Received\n₦200 has been credited to your account",
  "You received ₦50 cashback",
  "Get ₦50,000 loan now, repayment is easy. Pay later",
  "Your transfer of ₦2,000 to TOLU failed",
  "Payment request: JOHN is requesting a payment of ₦5,000",
];
for (const text of others) {
  test(`not a payment: ${text.replace(/\n/g, " / ")}`, () => assert.equal(read(text), null));
}

test("bank SMS keep reading as before", () => {
  const sms = "Acct: ****1234\nAmt: NGN5,000.00 DR\nDesc: POS SHOPRITE LEKKI\nAvail Bal: NGN11,294.88\nDate: 12-Dec-2026 14:03";
  assert.equal(notAPayment({ source: "sms", text: sms }), null);
  const { transaction } = parseAlert({ text: sms, subject: "GTBank" });
  assert.equal(transaction.type, "EXPENSE");
  assert.equal(transaction.amount, 5000);
  assert.equal(transaction.balance, 11294.88);
  assert.equal(transaction.description, "POS SHOPRITE LEKKI");
});
