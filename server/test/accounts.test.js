import test from "node:test";
import assert from "node:assert/strict";
import { accountChange, newAccount } from "../src/lib/accountSchema.js";

test("archiving an account changes nothing else", () => {
  assert.deepEqual(accountChange.parse({ archived: true }), { archived: true });
});

test("renaming an account keeps its balance and type", () => {
  assert.deepEqual(accountChange.parse({ name: " OPay " }), { name: "OPay" });
});

test("a new account starts as a bank account with nothing in it", () => {
  assert.deepEqual(newAccount.parse({ name: "GTBank" }), { name: "GTBank", type: "BANK", openingBalance: 0 });
});
