import { z } from "zod";

export const ACCOUNT_TYPES = ["CASH", "BANK", "CARD", "WALLET", "SAVINGS", "INVESTMENT", "LOAN"];

const fields = {
  name: z.string().trim().min(1, "Give the account a name").max(60),
  type: z.enum(ACCOUNT_TYPES),
  openingBalance: z.number().finite().min(-1e12).max(1e12),
  archived: z.boolean(),
};

export const newAccount = z.object({
  ...fields,
  type: fields.type.default("BANK"),
  openingBalance: fields.openingBalance.default(0),
  archived: fields.archived.optional(),
});

// A change to an account. No defaults here: anything left out must stay as it
// is. (newAccount.partial() would fill them in, so archiving an account would
// also set its balance back to zero and its type to Bank.)
export const accountChange = z.object(fields).partial();
