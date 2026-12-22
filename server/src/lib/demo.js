import crypto from "node:crypto";
import prisma from "./prisma.js";
import { ensureCategories, isMissingTable } from "./categories.js";

// Demo accounts let visitors click around a populated dashboard without
// signing up. Each visit gets its own throwaway user so nobody sees anyone
// else's edits, and every demo user is deleted after DEMO_TTL_HOURS.
//
// ".invalid" is a reserved TLD, so these addresses can never belong to a real
// person or receive mail.
export const DEMO_EMAIL_DOMAIN = "demo.kobopath.invalid";
export const DEMO_TTL_HOURS = 24;
// Months of history, including the current one, so yearly charts have shape.
const HISTORY_MONTHS = 9;

export function isDemoEmail(email) {
  return typeof email === "string" && email.endsWith(`@${DEMO_EMAIL_DOMAIN}`);
}

// Small deterministic PRNG so every demo has the same believable history.
function makeRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const pick = (random, items) => items[Math.floor(random() * items.length)];
const roundTo = (value, step) => Math.round(value / step) * step;

function dayAt(base, offsetDays, hour = 12) {
  const date = new Date(base);
  date.setDate(date.getDate() + offsetDays);
  date.setHours(hour, 0, 0, 0);
  return date;
}

// Everyday spending, weighted so a month lands around ₦85k — comfortably
// inside a ₦210k salary, the way a believable budget should look.
const EVERYDAY = [
  { weight: 45, category: "Food", names: ["Chicken Republic", "Shoprite", "Mama Put", "Domino's Pizza", "Market run"], min: 1500, max: 7000, account: "wallet" },
  { weight: 35, category: "Transport", names: ["Uber", "Bolt", "BRT card top-up", "Keke ride"], min: 800, max: 4500, account: "wallet" },
  { weight: 8, category: "Shopping", names: ["Jumia", "Konga", "Ikeja City Mall"], min: 3000, max: 15000, account: "bank" },
  { weight: 7, category: "Entertainment", names: ["Filmhouse cinema", "Bar with friends", "Suya night"], min: 1500, max: 6500, account: "cash" },
  { weight: 5, category: "Health", names: ["MedPlus pharmacy", "Gym day pass"], min: 2000, max: 7000, account: "cash" },
];
const TOTAL_WEIGHT = EVERYDAY.reduce((sum, kind) => sum + kind.weight, 0);

function pickWeighted(random) {
  let roll = random() * TOTAL_WEIGHT;
  for (const kind of EVERYDAY) {
    roll -= kind.weight;
    if (roll < 0) return kind;
  }
  return EVERYDAY[0];
}

// Builds and stores a demo user with ~3 months of accounts, transactions,
// transfers, budgets, goals and categorisation rules. Returns the user.
export async function createDemoUser() {
  // Opportunistic cleanup: expired demo users (and, by cascade, their data).
  const cutoff = new Date(Date.now() - DEMO_TTL_HOURS * 60 * 60 * 1000);
  await prisma.user.deleteMany({
    where: { email: { endsWith: `@${DEMO_EMAIL_DOMAIN}` }, createdAt: { lt: cutoff } },
  });

  const user = await prisma.user.create({
    data: {
      name: "Demo user",
      email: `demo-${crypto.randomUUID()}@${DEMO_EMAIL_DOMAIN}`,
      currency: "NGN",
      emailVerified: true,
    },
  });

  const [bank, wallet, cash] = await prisma.$transaction([
    prisma.account.create({ data: { userId: user.id, name: "GTBank Salary", type: "BANK", openingBalance: 120000 } }),
    prisma.account.create({ data: { userId: user.id, name: "Opay Wallet", type: "WALLET", openingBalance: 15000 } }),
    prisma.account.create({ data: { userId: user.id, name: "Cash", type: "CASH", openingBalance: 10000 } }),
  ]);
  const accountIds = { bank: bank.id, wallet: wallet.id, cash: cash.id };

  // A car loan gives net worth a liabilities side. Skipped if the database
  // doesn't have the LOAN account type yet.
  const loan = await prisma.account
    .create({ data: { userId: user.id, name: "Car loan", type: "LOAN", openingBalance: -600000 } })
    .catch(() => null);

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const random = makeRandom(20261128);
  const rows = [];
  const add = (type, amount, category, description, date, account) =>
    rows.push({ userId: user.id, type, amount, category, description, date, accountId: accountIds[account] });

  // HISTORY_MONTHS of history, ending today.
  const start = new Date(today.getFullYear(), today.getMonth() - (HISTORY_MONTHS - 1), 1);
  // A pay rise four months ago gives the income line some movement.
  const raiseFrom = new Date(today.getFullYear(), today.getMonth() - 3, 1);
  const days = Math.round((today - start) / 86400000);

  for (let offset = 0; offset <= days; offset += 1) {
    const date = dayAt(start, offset);
    const dayOfMonth = date.getDate();

    if (dayOfMonth === 25) {
      add("INCOME", date >= raiseFrom ? 210000 : 185000, "Salary", "Salary — Paystack", date, "bank");
    }
    if (dayOfMonth === 14 && date.getMonth() % 2 === 0) {
      add("INCOME", 65000, "Freelance", "Logo design — client invoice", date, "bank");
    }
    if (dayOfMonth === 3) add("EXPENSE", 18000, "Bills", "Spectranet internet", date, "bank");
    if (dayOfMonth === 5) add("EXPENSE", 9000, "Bills", "DSTV subscription", date, "bank");
    if (dayOfMonth === 10) add("EXPENSE", 15000, "Bills", "IKEDC electricity token", date, "bank");
    if (dayOfMonth === 12) add("EXPENSE", 4400, "Entertainment", "Netflix", date, "bank");
    if (dayOfMonth === 27) add("EXPENSE", 40000, "Savings", "PiggyVest auto-save", date, "bank");

    // Zero to two everyday purchases a day.
    const roll = random();
    const purchases = roll < 0.4 ? 0 : roll < 0.9 ? 1 : 2;
    for (let i = 0; i < purchases; i += 1) {
      const kind = pickWeighted(random);
      const amount = roundTo(kind.min + random() * (kind.max - kind.min), 100);
      add("EXPENSE", amount, kind.category, pick(random, kind.names), dayAt(start, offset, 9 + i * 6), kind.account);
    }
  }

  // Monthly moves between the user's own accounts, stored as transfer pairs.
  const transfers = [
    { day: 1, amount: 60000, description: "Wallet top-up", from: bank.id, to: wallet.id },
    { day: 2, amount: 15000, description: "ATM withdrawal", from: bank.id, to: cash.id },
    ...(loan ? [{ day: 20, amount: 30000, description: "Car loan repayment", from: bank.id, to: loan.id }] : []),
  ];
  for (let month = 0; month < HISTORY_MONTHS; month += 1) {
    for (const transfer of transfers) {
      const date = new Date(start.getFullYear(), start.getMonth() + month, transfer.day, 12);
      if (date > today) continue;
      const transferGroupId = crypto.randomUUID();
      const base = { userId: user.id, amount: transfer.amount, category: "Transfer", description: transfer.description, date, transferGroupId };
      rows.push({ ...base, type: "EXPENSE", accountId: transfer.from });
      rows.push({ ...base, type: "INCOME", accountId: transfer.to });
    }
  }

  const month = today.getMonth() + 1;
  const year = today.getFullYear();
  const targetDate = new Date(year, today.getMonth() + 5, 1);

  await prisma.$transaction([
    prisma.transaction.createMany({ data: rows }),
    prisma.budget.createMany({
      data: [
        { category: "Food", limitAmount: 50000 },
        { category: "Transport", limitAmount: 25000 },
        { category: "Shopping", limitAmount: 20000 },
        { category: "Entertainment", limitAmount: 10000 },
        { category: "Bills", limitAmount: 45000 },
      ].map((budget) => ({ ...budget, userId: user.id, month, year })),
    }),
    prisma.savingsGoal.createMany({
      data: [
        { userId: user.id, name: "Emergency fund", targetAmount: 500000, currentAmount: 215000 },
        { userId: user.id, name: "Lagos trip", targetAmount: 200000, currentAmount: 128000, targetDate },
        { userId: user.id, name: "New laptop", targetAmount: 650000, currentAmount: 90000 },
      ],
    }),
    prisma.categoryRule.createMany({
      data: [
        { userId: user.id, match: "uber", category: "Transport", type: "EXPENSE" },
        { userId: user.id, match: "bolt", category: "Transport", type: "EXPENSE" },
        { userId: user.id, match: "dstv", category: "Bills", type: "EXPENSE" },
        { userId: user.id, match: "paystack", category: "Salary", type: "INCOME" },
      ],
    }),
  ]);

  // Give the demo its category list up front (skipped if the database
  // hasn't been updated with the categories table yet).
  try {
    await ensureCategories(user.id);
  } catch (err) {
    if (!isMissingTable(err)) throw err;
  }

  const inDays = (n) => new Date(`${new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)}T00:00:00Z`);
  try {
    await prisma.debt.create({
      data: { userId: user.id, person: "Kemi", direction: "OWED_TO_ME", amount: 25000, note: "Shoes", dueDate: inDays(5), payments: { create: { amount: 10000, date: inDays(-3) } } },
    });
    await prisma.debt.create({ data: { userId: user.id, person: "Uncle Femi", direction: "I_OWE", amount: 40000, note: "Laptop repair", dueDate: inDays(12) } });
  } catch (err) {
    if (!isMissingTable(err)) throw err;
  }

  return user;
}
