// Turns an uploaded statement into a table of rows (arrays of cells), whatever
// format the bank sent it in. Cells stay as strings, numbers or Dates;
// csv.js's parseDate/parseAmount understand all three.
//
// Supported:
//   .csv / .txt       — comma, semicolon or tab separated
//   .xlsx             — modern Excel (read-excel-file, loaded only when needed)
//   .xls (HTML)       — many banks' "Excel" downloads are really an HTML table
//   .xls (XML 2003)   — SpreadsheetML, another common bank export
//   .pdf              — text-based PDF statements, password-protected ones
//                       included (pdfStatement.js); not scanned images
// Not supported: legacy binary .xls (Excel 97–2003) — the user is asked to
// re-save it as .xlsx or CSV, which every spreadsheet app can do.

import { detectDelimiter, parseCsv } from "./csv";

export class UnsupportedFileError extends Error {}

const nonEmpty = (rows) =>
  rows.filter((cells) => cells.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== ""));

function startsWith(bytes, signature) {
  return signature.every((value, index) => bytes[index] === value);
}

// Pick the sheet that looks most like a statement: the one with most rows.
function largestSheet(sheets) {
  let best = [];
  for (const { data } of sheets) {
    const rows = nonEmpty(data || []);
    if (rows.length > best.length) best = rows;
  }
  return best;
}

async function readXlsx(file) {
  const { default: readExcelFile } = await import("read-excel-file/browser");
  const sheets = await readExcelFile(file);
  return largestSheet(sheets);
}

const cellText = (node) => (node.textContent || "").replace(/\s+/g, " ").trim();

// The table with the most rows on an HTML page.
function readHtmlTable(text) {
  const doc = new DOMParser().parseFromString(text, "text/html");
  let best = [];
  for (const table of doc.querySelectorAll("table")) {
    const rows = [...table.querySelectorAll("tr")].map((tr) => [...tr.querySelectorAll("th,td")].map(cellText));
    if (rows.length > best.length) best = rows;
  }
  return nonEmpty(best);
}

// Excel 2003 XML ("SpreadsheetML"): <Worksheet><Table><Row><Cell><Data>.
function readSpreadsheetMl(text) {
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.querySelector("parsererror")) return [];
  const byLocal = (root, name) => [...root.getElementsByTagName("*")].filter((n) => n.localName === name);
  const sheets = byLocal(doc, "Worksheet").map((sheet) => ({
    data: byLocal(sheet, "Row").map((row) => {
      const cells = [];
      for (const cell of byLocal(row, "Cell")) {
        // ss:Index lets a row skip empty columns.
        const index = cell.getAttribute("ss:Index") || cell.getAttributeNS("urn:schemas-microsoft-com:office:spreadsheet", "Index");
        if (index) while (cells.length < Number(index) - 1) cells.push("");
        cells.push(cellText(cell));
      }
      return cells;
    }),
  }));
  return largestSheet(sheets);
}

export async function readStatement(file, options = {}) {
  const name = file.name.toLowerCase();
  const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());

  // ZIP container → .xlsx (whatever the extension says).
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04])) {
    if (name.endsWith(".xlsb")) {
      throw new UnsupportedFileError("Binary Excel files (.xlsb) can’t be read. Save the file as .xlsx or CSV and try again.");
    }
    return readXlsx(file);
  }

  // OLE container → legacy binary .xls.
  if (startsWith(head, [0xd0, 0xcf, 0x11, 0xe0])) {
    throw new UnsupportedFileError(
      "This is an older Excel file (.xls from Excel 97–2003), which can’t be read here. Open it in Excel or Google Sheets, save it as .xlsx or CSV, and upload that."
    );
  }

  // %PDF → text-based PDF statement (scanned ones are explained, not read).
  if (startsWith(head, [0x25, 0x50, 0x44, 0x46])) {
    const { readPdfStatement, PdfNoTextError } = await import("./pdfStatement");
    try {
      return await readPdfStatement(file, options.password);
    } catch (err) {
      if (err instanceof PdfNoTextError) throw new UnsupportedFileError(err.message);
      throw err;
    }
  }

  const text = (await file.text()).replace(/^﻿/, "");
  const start = text.slice(0, 2000).toLowerCase();

  // XML first: SpreadsheetML also contains a <Table> element.
  if (start.includes("urn:schemas-microsoft-com:office:spreadsheet") || (start.includes("<?xml") && start.includes("<workbook"))) {
    return readSpreadsheetMl(text);
  }
  if (start.includes("<html") || start.includes("<table")) return readHtmlTable(text);

  return parseCsv(text, detectDelimiter(text));
}
