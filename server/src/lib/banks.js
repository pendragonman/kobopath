// Which bank or wallet an alert came from, and which of the user's accounts
// it belongs in. Only the sender is used (SMS sender ID, email From address,
// or the subject line), never the message body: a Moniepoint alert for a
// transfer "TO … OPay" is still a Moniepoint transaction.

import prisma from "./prisma.js";
import { isMissingTable } from "./categories.js";

// keys are compared with spaces and punctuation removed, lower case.
export const BANKS = [
  { name: "OPay", type: "WALLET", keys: ["opay"] },
  { name: "PalmPay", type: "WALLET", keys: ["palmpay"] },
  { name: "Moniepoint", type: "BANK", keys: ["moniepoint"] },
  { name: "Kuda", type: "BANK", keys: ["kuda"] },
  { name: "GTBank", type: "BANK", keys: ["gtbank", "gtb", "guaranty", "gtco"] },
  { name: "Access Bank", type: "BANK", keys: ["accessbank", "access"] },
  { name: "Zenith Bank", type: "BANK", keys: ["zenith"] },
  { name: "First Bank", type: "BANK", keys: ["firstbank", "fbn"] },
  { name: "UBA", type: "BANK", keys: ["uba", "unitedbank"] },
  { name: "Fidelity Bank", type: "BANK", keys: ["fidelity"] },
  { name: "FCMB", type: "BANK", keys: ["fcmb"] },
  { name: "Sterling Bank", type: "BANK", keys: ["sterling"] },
  { name: "Union Bank", type: "BANK", keys: ["unionbank"] },
  { name: "Wema Bank", type: "BANK", keys: ["wema", "alat"] },
  { name: "Stanbic IBTC", type: "BANK", keys: ["stanbic"] },
  { name: "Ecobank", type: "BANK", keys: ["ecobank"] },
  { name: "Polaris Bank", type: "BANK", keys: ["polaris"] },
  { name: "Keystone Bank", type: "BANK", keys: ["keystone"] },
  { name: "Providus Bank", type: "BANK", keys: ["providus"] },
  { name: "Jaiz Bank", type: "BANK", keys: ["jaiz"] },
  { name: "Globus Bank", type: "BANK", keys: ["globus"] },
  { name: "Titan Trust Bank", type: "BANK", keys: ["titan"] },
  { name: "Premium Trust Bank", type: "BANK", keys: ["premiumtrust"] },
  { name: "Optimus Bank", type: "BANK", keys: ["optimus"] },
  { name: "Parallex Bank", type: "BANK", keys: ["parallex"] },
  { name: "SunTrust Bank", type: "BANK", keys: ["suntrust"] },
  { name: "Lotus Bank", type: "BANK", keys: ["lotus"] },
  { name: "TAJBank", type: "BANK", keys: ["tajbank"] },
  { name: "Signature Bank", type: "BANK", keys: ["signaturebank"] },
  { name: "VFD (VBank)", type: "BANK", keys: ["vbank", "vfd"] },
  { name: "Carbon", type: "WALLET", keys: ["carbon"] },
  { name: "FairMoney", type: "BANK", keys: ["fairmoney"] },
  { name: "Paga", type: "WALLET", keys: ["paga"] },
  { name: "9PSB", type: "WALLET", keys: ["9psb", "9mobilepsb"] },
  { name: "MoMo PSB", type: "WALLET", keys: ["momo"] },
  { name: "SmartCash", type: "WALLET", keys: ["smartcash"] },
  { name: "Chipper Cash", type: "WALLET", keys: ["chipper"] },
  { name: "Sparkle", type: "BANK", keys: ["sparkle"] },
  { name: "Rubies", type: "BANK", keys: ["rubies"] },
];

const squash = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");

function bankIn(value) {
  const text = squash(value);
  if (!text) return null;
  // Longest key first, so "accessbank" beats a shorter key elsewhere.
  let best = null;
  let bestLength = 0;
  for (const bank of BANKS) {
    for (const key of bank.keys) {
      if (key.length > bestLength && text.includes(key)) {
        best = bank;
        bestLength = key.length;
      }
    }
  }
  return best;
}

// sender: SMS sender ID ("GTBank", "OPay"), or an email From ("Moniepoint <no-reply@moniepoint.com>").
export function identifyBank({ sender, subject } = {}) {
  const fromAddress = String(sender || "");
  const domain = /@([^>\s]+)/.exec(fromAddress)?.[1];
  // A phone number sender isn't a bank.
  if (fromAddress && !/[a-z]/i.test(fromAddress)) return bankIn(subject);
  return bankIn(domain) || bankIn(fromAddress.replace(/@.*$/, "")) || bankIn(subject);
}

const accountMatches = (account, bank) => {
  const name = squash(account.name);
  return bank.keys.some((key) => name.includes(key)) || name.includes(squash(bank.name));
};

// Remember which bank an account is for. Optional: if the table isn't there
// yet (before the database update), matching by name still works.
async function link(userId, bank, accountId) {
  try {
    await prisma.bankLink.upsert({
      where: { userId_bank: { userId, bank: bank.name } },
      create: { userId, bank: bank.name, accountId },
      update: { accountId },
    });
  } catch (err) {
    // A missing table, or this account already linked to another bank: keep going.
    if (!isMissingTable(err) && err?.code !== "P2002") console.error("Bank link not saved:", err.message);
  }
}

async function linkedAccount(userId, bank) {
  try {
    const found = await prisma.bankLink.findUnique({
      where: { userId_bank: { userId, bank: bank.name } },
      select: { account: { select: { id: true, name: true, archived: true } } },
    });
    return found?.account || null;
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
}

// The account for this bank: the one linked to it (whatever it's called
// now), else the user's account with the bank in its name, else a new one.
// A new account's opening balance is worked back from the balance in the
// alert, so its balance is right from the first transaction. Returns
// { id, name, created } or null when the bank isn't known.
export async function accountForBank(userId, bank, tx) {
  if (!bank) return null;
  const linked = await linkedAccount(userId, bank);
  if (linked) return linked.archived ? null : { id: linked.id, name: linked.name, created: false };

  const accounts = await prisma.account.findMany({ where: { userId }, select: { id: true, name: true, archived: true } });
  const match = accounts.find((a) => !a.archived && accountMatches(a, bank));
  if (match) {
    await link(userId, bank, match.id);
    return { id: match.id, name: match.name, created: false };
  }
  // An archived account for this bank: the user put it away, so don't make a new one.
  if (accounts.some((a) => a.archived && accountMatches(a, bank))) return null;

  let openingBalance = 0;
  if (tx && typeof tx.balance === "number" && Number.isFinite(tx.balance)) {
    const signed = tx.type === "INCOME" ? tx.amount : -tx.amount;
    openingBalance = Math.round((tx.balance - signed) * 100) / 100;
  }
  // The bank's name is taken by an account that isn't for it: add a suffix.
  const taken = new Set(accounts.map((a) => a.name.toLowerCase()));
  let name = bank.name;
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) name = `${bank.name} ${n}`;
  const created = await prisma.account.create({
    data: { userId, name, type: bank.type, openingBalance },
    select: { id: true, name: true },
  });
  await link(userId, bank, created.id);
  return { ...created, created: true };
}
