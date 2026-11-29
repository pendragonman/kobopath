// Reads a text-based PDF bank statement into a table of rows (arrays of
// cells), so it goes through the same column mapping and preview as CSV and
// Excel. PDFs have no table structure, only text placed at x/y positions, so
// the table is rebuilt:
//
//   1. text pieces on the same baseline form a line; pieces far apart on a
//      line are separate cells;
//   2. the line that looks like column headings (Date, Narration, Debit…)
//      defines the columns, and every later piece goes to the column it sits
//      under (amounts are often right-aligned, so overlap decides, then the
//      nearest column);
//   3. a line with no date and no amount right under a transaction is a
//      wrapped narration, and joins the row above;
//   4. repeated headings on later pages and page footers are dropped.
//
// pdf.js is loaded only when a PDF is uploaded.

import { findHeaderRow, parseAmount, parseDate } from "./csv";

export class PdfPasswordError extends Error {
  constructor(incorrect) {
    super(incorrect ? "That password didn’t open the PDF." : "This PDF is protected with a password.");
    this.name = "PdfPasswordError";
    this.incorrect = incorrect;
  }
}

export class PdfNoTextError extends Error {}

const DATE_RE = /\b(\d{1,2}[-/. ](\d{1,2}|[A-Za-z]{3,9})[-/. ,]+\d{2,4}|\d{4}-\d{1,2}-\d{1,2}|[A-Za-z]{3,9} \d{1,2},? \d{4})\b/;
const AMOUNT_RE = /^[-(]?\s?(?:NGN|₦|N)?\s?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?\)?\s?(?:CR|DR)?$|^[-(]?\s?(?:NGN|₦|N)?\s?\d+\.\d{2}\)?\s?(?:CR|DR)?$/i;

const looksLikeDate = (text) => DATE_RE.test(text) && parseDate(text.match(DATE_RE)[0]) !== null;
const looksLikeAmount = (text) => AMOUNT_RE.test(text.trim()) && parseAmount(text) !== null;

async function loadPdfJs() {
  const pdfjs = await import("pdfjs-dist");
  const { default: workerUrl } = await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  return pdfjs;
}

// All text pieces, with page-independent positions (pages stacked downwards).
async function readPieces(pdf) {
  const pieces = [];
  let offset = 0;
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const page = await pdf.getPage(n);
    const { height } = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    for (const item of content.items) {
      const text = (item.str || "").replace(/\s+/g, " ").trim();
      if (!text) continue;
      const [, , , d, x, y] = item.transform;
      const size = Math.abs(d) || item.height || 8;
      pieces.push({ text, x, right: x + (item.width || text.length * size * 0.5), top: offset + (height - y), size, page: n });
    }
    offset += height + 50; // a gap between pages so lines never merge across them
  }
  return pieces;
}

// Pieces on (nearly) the same baseline, left to right.
function groupLines(pieces) {
  const sorted = [...pieces].sort((a, b) => a.top - b.top || a.x - b.x);
  const lines = [];
  for (const piece of sorted) {
    const line = lines[lines.length - 1];
    if (line && Math.abs(piece.top - line.top) <= Math.max(2, Math.min(piece.size, line.size) * 0.45)) {
      line.pieces.push(piece);
    } else {
      lines.push({ top: piece.top, size: piece.size, page: piece.page, pieces: [piece] });
    }
  }
  for (const line of lines) line.pieces.sort((a, b) => a.x - b.x);
  return lines;
}

// Neighbouring pieces closer than about a character's width are one cell.
function cellsOf(line) {
  const cells = [];
  for (const piece of line.pieces) {
    const last = cells[cells.length - 1];
    if (last && piece.x - last.right < Math.max(3, piece.size * 0.9)) {
      last.text += (piece.x - last.right > piece.size * 0.15 ? " " : "") + piece.text;
      last.right = Math.max(last.right, piece.right);
    } else {
      cells.push({ text: piece.text, x: piece.x, right: piece.right });
    }
  }
  return cells;
}

function columnFor(cell, columns) {
  let best = -1;
  let bestOverlap = 0;
  columns.forEach((col, i) => {
    const overlap = Math.min(cell.right, col.right) - Math.max(cell.x, col.x);
    if (overlap > bestOverlap) {
      best = i;
      bestOverlap = overlap;
    }
  });
  if (best !== -1) return best;
  // No overlap: nearest column by distance between the two ranges.
  let nearest = 0;
  let distance = Infinity;
  columns.forEach((col, i) => {
    const d = cell.right < col.x ? col.x - cell.right : cell.x - col.right;
    if (d < distance) {
      nearest = i;
      distance = d;
    }
  });
  return nearest;
}

export function buildTable(pieces) {
  const lines = groupLines(pieces);
  const naive = lines.map((line) => cellsOf(line));
  const headerIndex = findHeaderRow(naive.map((cells) => cells.map((c) => c.text)));
  const headerCells = naive[headerIndex];

  // No recognisable headings: hand back plain lines and let the user (or the
  // AI) map the columns.
  // findHeaderRow answers 0 both for "row 0" and "none"; check row 0 directly.
  const isHeading = (cells) => findHeaderRow([[""], cells.map((c) => c.text)]) === 1;
  if (!headerCells || headerCells.length < 2 || !isHeading(headerCells)) {
    return naive.map((cells) => cells.map((c) => c.text));
  }

  // Columns span from each heading to just before the next one, so values
  // that are wider than their heading still land in the right column.
  const columns = headerCells.map((cell, i) => ({
    x: i === 0 ? -Infinity : cell.x - 2,
    right: i === headerCells.length - 1 ? Infinity : headerCells[i + 1].x - 2,
    title: cell.text,
  }));
  const headerKey = headerCells.map((c) => c.text.toLowerCase()).join("|");
  // Wrapped text only ever belongs to text columns (narration, reference…),
  // never to dates or money, which keeps footers and totals out.
  const NUMERIC_TITLE = /date|time|debit|credit|amount|balance|withdraw|deposit|money|^dr$|^cr$|\bin\b|\bout\b/i;
  const textColumn = columns.map((col) => !NUMERIC_TITLE.test(col.title));

  // Each text piece goes to its own column (pieces from neighbouring columns
  // can sit closer together than words within a cell).
  const placed = [];
  for (let i = headerIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (naive[i].map((c) => c.text.toLowerCase()).join("|") === headerKey) continue; // headings repeated on a new page
    const cells = new Array(columns.length).fill("");
    for (const piece of line.pieces) {
      const col = columnFor(piece, columns);
      cells[col] = cells[col] ? `${cells[col]}${piece.x - lastRight(line, piece) > piece.size * 0.15 ? " " : ""}${piece.text}` : piece.text;
    }
    const anchor = line.pieces.some((pc) => looksLikeDate(pc.text)) || cells.some((text, col) => !textColumn[col] && looksLikeAmount(text));
    placed.push({ line, cells, anchor });
  }

  // A wrapped narration line joins the nearest transaction line on the same
  // page (it can sit above or below it); lines too far from any are dropped.
  const groups = new Map(); // anchor index -> [placed lines]
  placed.forEach((item, i) => {
    if (item.anchor) groups.set(i, [item]);
  });
  placed.forEach((item, i) => {
    if (item.anchor) return;
    let best = -1;
    let bestGap = Infinity;
    for (const j of [findAnchor(placed, i, -1), findAnchor(placed, i, 1)]) {
      if (j === -1 || placed[j].line.page !== item.line.page) continue;
      const gap = Math.abs(placed[j].line.top - item.line.top);
      if (gap < bestGap || (gap === bestGap && j < i)) {
        best = j;
        bestGap = gap;
      }
    }
    const limit = Math.max(item.line.size, 6) * 2.6;
    if (best !== -1 && bestGap <= limit) groups.get(best).push(item);
  });

  const rows = [headerCells.map((c) => c.text)];
  for (const [, items] of [...groups].sort((a, b) => a[0] - b[0])) {
    items.sort((a, b) => a.line.top - b.line.top);
    const row = new Array(columns.length).fill("");
    for (const item of items) {
      item.cells.forEach((text, col) => {
        if (!text || (!item.anchor && !textColumn[col])) return;
        row[col] = row[col] ? `${row[col]} ${text}` : text;
      });
    }
    rows.push(row);
  }
  return rows;
}

// Right edge of the piece before `piece` on the same line.
function lastRight(line, piece) {
  const i = line.pieces.indexOf(piece);
  return i > 0 ? line.pieces[i - 1].right : piece.x;
}

function findAnchor(placed, from, step) {
  for (let j = from + step; j >= 0 && j < placed.length; j += step) {
    if (placed[j].anchor) return j;
  }
  return -1;
}

export async function readPdfStatement(file, password) {
  const pdfjs = await loadPdfJs();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({ data, password: password || undefined, isEvalSupported: false });
  let pdf;
  try {
    pdf = await task.promise;
  } catch (err) {
    task.destroy();
    if (err?.name === "PasswordException") throw new PdfPasswordError(err.code === pdfjs.PasswordResponses.INCORRECT_PASSWORD);
    throw err;
  }
  try {
    const pieces = await readPieces(pdf);
    if (pieces.length < 20) {
      throw new PdfNoTextError(
        "This PDF looks like a scanned picture, so there’s no text to read. Ask your bank for the statement as a downloaded PDF, Excel or CSV file."
      );
    }
    return buildTable(pieces);
  } finally {
    task.destroy();
  }
}
