import prisma from "./prisma.js";

// The starter list every account gets. Before categories lived in the
// database this was a hardcoded constant on both client and server.
export const DEFAULT_CATEGORIES = [
  { name: "Salary", kind: "INCOME", color: "#16a34a" },
  { name: "Freelance", kind: "INCOME", color: "#0d9488" },
  { name: "Investment", kind: "INCOME", color: "#0284c7" },
  { name: "Food", kind: "EXPENSE", color: "#d97706" },
  { name: "Transport", kind: "EXPENSE", color: "#a78bfa" },
  { name: "Rent", kind: "EXPENSE", color: "#7c3aed" },
  { name: "Bills", kind: "EXPENSE", color: "#4f46e5" },
  { name: "Entertainment", kind: "EXPENSE", color: "#db2777" },
  { name: "Shopping", kind: "EXPENSE", color: "#e11d48" },
  { name: "Health", kind: "EXPENSE", color: "#059669" },
  { name: "Education", kind: "EXPENSE", color: "#2563eb" },
  { name: "Savings", kind: "EXPENSE", color: "#65a30d" },
  { name: "Other", kind: "BOTH", color: "#64748b" },
];

// Kept for anything that still needs the plain names.
export const CATEGORIES = DEFAULT_CATEGORIES.map((category) => category.name);

// Used for transfers between a user's own accounts; never a real category.
export const RESERVED_NAMES = ["transfer"];

export const KINDS = ["INCOME", "EXPENSE", "BOTH"];

// The catch-all that imports and rules fall back to. It can be recoloured,
// but not renamed, archived or deleted.
export const PROTECTED_NAME = "Other";
export const isProtected = (category) => category.name.toLowerCase() === PROTECTED_NAME.toLowerCase();

const EXTRA_COLORS = ["#f59e0b", "#14b8a6", "#8b5cf6", "#ef4444", "#0ea5e9", "#84cc16"];

// True when the Category table hasn't been created in this database yet
// (the schema change hasn't been applied). Callers fall back to defaults.
export function isMissingTable(err) {
  return err?.code === "P2021" || /does not exist/i.test(err?.message || "");
}

// Gives a user their category list the first time it's needed: the defaults,
// plus any other names already used by their transactions, budgets or rules,
// so nothing they've recorded is left without a category.
export async function ensureCategories(userId) {
  const existing = await prisma.category.count({ where: { userId } });
  if (existing > 0) return;

  const [txNames, budgetNames, ruleNames] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, transferGroupId: null },
      distinct: ["category"],
      select: { category: true },
    }),
    prisma.budget.findMany({ where: { userId }, distinct: ["category"], select: { category: true } }),
    prisma.categoryRule.findMany({ where: { userId }, distinct: ["category"], select: { category: true } }),
  ]);

  const known = new Set(DEFAULT_CATEGORIES.map((c) => c.name.toLowerCase()));
  const extras = [];
  for (const { category } of [...txNames, ...budgetNames, ...ruleNames]) {
    const key = category.trim().toLowerCase();
    if (!key || known.has(key) || RESERVED_NAMES.includes(key)) continue;
    known.add(key);
    extras.push({ name: category.trim(), kind: "BOTH", color: EXTRA_COLORS[extras.length % EXTRA_COLORS.length] });
  }

  await prisma.category.createMany({
    data: [...DEFAULT_CATEGORIES, ...extras].map((c) => ({ ...c, userId })),
    skipDuplicates: true,
  });
}
