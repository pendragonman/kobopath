// Small, dependency-free CSV reader used by the import screen.
// Bank and wallet exports vary a lot, so the goal is to guess well and let the
// user correct the guess with the column pickers.

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

const DATE_HINTS = ["date", "transaction date", "posted", "value date", "trans. time", "transaction time", "time"];
const DESC_HINTS = [
  "description",
  "narration",
  "particulars",
  "particular",
  "details",
  "memo",
  "payee",
  "remark",
  "narrative",
  "beneficiary",
  "reference",
];

// Summary lines at the end of a statement, not transactions.
const SUMMARY_ROW = /^(totals?|sub-?total|opening balance|closing balance|balance (b\/f|c\/f|brought forward|carried forward))\b/i;
const AMOUNT_HINTS = ["amount", "value", "total"];
const DEBIT_HINTS = ["debit", "withdrawal", "money out", "paid out"];
const CREDIT_HINTS = ["credit", "deposit", "money in", "paid in"];
const TYPE_HINTS = ["type", "dr/cr", "direction", "transaction type"];

const pad = (n) => String(n).padStart(2, "0");

function validDate(year, month, day) {
  if (!year || !month || !day) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

// Returns YYYY-MM-DD or null. Day-first is assumed (NG/UK convention) and only
// swapped when the second number cannot be a month.
export function parseDate(raw) {
  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) return null;
    return `${raw.getFullYear()}-${pad(raw.getMonth() + 1)}-${pad(raw.getDate())}`;
  }
  const value = String(raw ?? "").trim();
  if (!value) return null;

  // Excel date serial (days since 1899-12-30), e.g. 45624 → 2024-11-28.
  // Only plausible ranges (1955–2119), so ordinary numbers aren't misread.
  if (/^\d{5}(\.\d+)?$/.test(value)) {
    const serial = Math.floor(Number(value));
    if (serial >= 20000 && serial <= 80000) {
      const d = new Date(Date.UTC(1899, 11, 30) + serial * 86400000);
      return validDate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
    }
    return null;
  }

  let parts = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(value);
  if (parts) return validDate(+parts[1], +parts[2], +parts[3]);

  parts = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{2,4})$/.exec(value);
  if (parts) {
    let day = +parts[1];
    let month = +parts[2];
    if (month > 12 && day <= 12) {
      month = +parts[1];
      day = +parts[2];
    }
    const year = parts[3].length === 2 ? `20${parts[3]}` : parts[3];
    return validDate(+year, month, day);
  }

  parts = /^(\d{1,2})[ -]([A-Za-z]{3,})[ -](\d{2,4})$/.exec(value);
  if (parts) {
    const month = MONTHS[parts[2].slice(0, 3).toLowerCase()];
    const year = parts[3].length === 2 ? `20${parts[3]}` : parts[3];
    if (month) return validDate(+year, month, +parts[1]);
  }

  parts = /^([A-Za-z]{3,})[ -](\d{1,2}),?[ -](\d{2,4})$/.exec(value);
  if (parts) {
    const month = MONTHS[parts[1].slice(0, 3).toLowerCase()];
    const year = parts[3].length === 2 ? `20${parts[3]}` : parts[3];
    if (month) return validDate(+year, month, +parts[2]);
  }

  // Anything with a trailing time is read by the platform parser, using local
  // parts so a timezone offset cannot push the date onto the wrong day.
  const fallback = new Date(value);
  if (Number.isNaN(fallback.getTime())) return null;
  const year = fallback.getFullYear();
  if (year < 1950 || year > 2150) return null;
  return `${year}-${pad(fallback.getMonth() + 1)}-${pad(fallback.getDate())}`;
}

// Handles "1,500.00", "₦1,500", "-1500", "−1,500" (Unicode minus),
// "(25.00)", "25.00-", "1,500.00 DR" / "1,500.00 CR" and plain numbers from
// spreadsheets.
export function parseAmount(raw) {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return null;
    return { amount: Math.abs(raw), negative: raw < 0 };
  }
  let value = String(raw ?? "").trim().replace(/\u2212/g, "-");
  if (!value) return null;

  let negative = false;
  // DR/CR markers, before or after the number (debit = money out).
  const marker = /(?:^|\s)(dr|cr)\.?$/i.exec(value) || /^(dr|cr)\.?\s/i.exec(value);
  if (marker) {
    if (marker[1].toLowerCase() === "dr") negative = true;
    value = value.replace(marker[0], " ").trim();
  }
  if (/^\(.*\)$/.test(value)) {
    negative = true;
    value = value.slice(1, -1);
  }
  if (/-$/.test(value)) {
    negative = true;
    value = value.replace(/-$/, "");
  }
  // A minus anywhere before the first digit: "-1500", "₦-1,500", "- 1500".
  if (/^[^0-9]*-/.test(value)) negative = true;

  value = value.replace(/[^0-9.]/g, "");
  if (!value || value === ".") return null;

  const amount = Number(value);
  if (!Number.isFinite(amount)) return null;

  return { amount: Math.abs(amount), negative: negative || amount < 0 };
}

// Looks at the first 40 lines, not just the first: statements often open
// with a title or account line that has no separators at all.
export function detectDelimiter(text) {
  const lines = String(text ?? "").split(/\r?\n/).slice(0, 40);
  const candidates = [",", ";", "\t"];
  const counts = candidates.map((delimiter) => [
    delimiter,
    Math.max(0, ...lines.map((line) => line.split(delimiter).length - 1)),
  ]);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ",";
}

export function parseCsv(text, delimiter = ",") {
  const clean = String(text ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < clean.length; i += 1) {
    const char = clean[i];

    if (quoted) {
      if (char === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
      continue;
    }

    if (char === '"') {
      quoted = true;
    } else if (char === delimiter) {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") {
      field += char;
    }
  }

  row.push(field);
  rows.push(row);

  return rows.filter((cells) => cells.some((cell) => String(cell).trim() !== ""));
}

// Bank statements often start with a few lines of account details (name,
// account number, period, opening balance) before the real column headings.
// Pick the row within the first 40 that looks most like a header: it names a
// date column and an amount, debit or credit column.
export function findHeaderRow(table) {
  let best = 0;
  let bestScore = 0;
  const limit = Math.min(table.length, 40);
  for (let i = 0; i < limit; i += 1) {
    const cells = table[i].map((cell) => String(cell ?? "").trim().toLowerCase());
    const has = (hints) => cells.some((cell) => cell && hints.some((hint) => cell === hint || cell.includes(hint)));
    const dateish = has(DATE_HINTS);
    const money = has(AMOUNT_HINTS) || has(DEBIT_HINTS) || has(CREDIT_HINTS);
    const score = (dateish ? 2 : 0) + (money ? 2 : 0) + (has(DESC_HINTS) ? 1 : 0);
    if (score > bestScore) {
      best = i;
      bestScore = score;
    }
    if (score === 5) break;
  }
  return bestScore >= 4 ? best : 0;
}

// Hints are in priority order: an earlier hint wins even if a later one
// matches more exactly, so "Remarks" beats "Reference" for the description.
function findColumnIndex(headers, hints) {
  const lower = headers.map((header) => String(header).trim().toLowerCase());
  for (const hint of hints) {
    const exact = lower.indexOf(hint);
    if (exact !== -1) return exact;
    const loose = lower.findIndex((header) => header.includes(hint));
    if (loose !== -1) return loose;
  }
  return null;
}

export function guessMapping(headers) {
  const debit = findColumnIndex(headers, DEBIT_HINTS);
  const credit = findColumnIndex(headers, CREDIT_HINTS);
  const hasSplit = debit !== null || credit !== null;

  return {
    date: findColumnIndex(headers, DATE_HINTS),
    description: findColumnIndex(headers, DESC_HINTS),
    amount: hasSplit ? null : findColumnIndex(headers, AMOUNT_HINTS),
    debit,
    credit,
    type: findColumnIndex(headers, TYPE_HINTS),
    unsigned: "EXPENSE",
  };
}

// A single amount column with no sign at all cannot say which way the money
// went. When the column mixes negative and positive values the sign is
// meaningful, so a bare positive is income; when every value is positive it is
// almost always a spending statement, so it defaults to an expense.
export function suggestUnsigned(records, amountIndex) {
  if (amountIndex === null || amountIndex === undefined) return "EXPENSE";

  let sawNegative = false;
  let sawPositive = false;

  for (const record of records) {
    const parsed = parseAmount(record[amountIndex]);
    if (!parsed || parsed.amount === 0) continue;
    if (parsed.negative) sawNegative = true;
    else sawPositive = true;
    if (sawNegative && sawPositive) return "INCOME";
  }

  return "EXPENSE";
}

// Turns raw CSV cells into transaction rows, reporting what could not be read.
export function buildRows(records, mapping) {
  const rows = [];
  const badDates = [];
  let skipped = 0;

  const explicitType = (record) => {
    if (mapping.type === null || mapping.type === undefined) return null;
    const value = String(record[mapping.type] ?? "").toLowerCase();
    if (/(debit|withdraw|expense|\bout\b|^dr\b)/.test(value)) return "EXPENSE";
    if (/(credit|deposit|income|\bin\b|^cr\b)/.test(value)) return "INCOME";
    return null;
  };

  const cell = (record, index) => (index === null || index === undefined ? "" : record[index]);

  for (const [index, record] of records.entries()) {
    const first = record.find((value) => value !== null && value !== undefined && String(value).trim() !== "");
    if (first !== undefined && SUMMARY_ROW.test(String(first).trim())) continue;
    const date = parseDate(cell(record, mapping.date));
    if (!date) {
      badDates.push(index + 2);
      continue;
    }

    const description = String(cell(record, mapping.description) ?? "").trim().slice(0, 200);
    let amount = null;
    let type = null;

    if (mapping.debit !== null || mapping.credit !== null) {
      const debit = parseAmount(cell(record, mapping.debit));
      const credit = parseAmount(cell(record, mapping.credit));
      if (debit && debit.amount > 0) {
        amount = debit.amount;
        type = "EXPENSE";
      } else if (credit && credit.amount > 0) {
        amount = credit.amount;
        type = "INCOME";
      }
    } else if (mapping.amount !== null) {
      const parsed = parseAmount(cell(record, mapping.amount));
      if (parsed && parsed.amount > 0) {
        amount = parsed.amount;
        type = parsed.negative ? "EXPENSE" : mapping.unsigned === "INCOME" ? "INCOME" : "EXPENSE";
      }
    }

    if (amount === null) {
      skipped += 1;
      continue;
    }

    // An explicit Debit/Credit-style column beats the sign of the amount.
    rows.push({ date, description, amount, type: explicitType(record) || type });
  }

  return { rows, badDates, skipped };
}
