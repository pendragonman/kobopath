import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { formatMoney } from "../format";
import { useCategories } from "../context/CategoriesContext";
import { guessMapping, buildRows, suggestUnsigned, findHeaderRow } from "../csv";
import { readStatement, UnsupportedFileError } from "../spreadsheet";
import Banner from "../components/Banner";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";
import { IconSparkle } from "../components/icons";

const CHUNK = 500;
const PREVIEW_LIMIT = 2000;
const PREVIEW_ROWS = 12;

function ColumnSelect({ label, value, onChange, headers }) {
  return (
    <label className="import-field">
      <span>{label}</span>
      <select
        value={value === null || value === undefined ? "" : String(value)}
        onChange={(event) => onChange(event.target.value === "" ? null : Number(event.target.value))}
      >
        <option value="">Not used</option>
        {headers.map((heading, index) => (
          <option key={`${heading}-${index}`} value={index}>
            {heading}
          </option>
        ))}
      </select>
    </label>
  );
}

function Import() {
  const { user } = useAuth();
  const { notify } = useToast();
  const currency = user?.currency || "NGN";

  const [rules, setRules] = useState([]);
  const [accounts, setAccounts] = useState([]);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const { namesFor } = useCategories();
  const [ruleForm, setRuleForm] = useState({ match: "", category: "Other", type: "ANY" });
  const [ruleError, setRuleError] = useState("");
  const [addingRule, setAddingRule] = useState(false);
  const [applyOpen, setApplyOpen] = useState(false);
  const [applying, setApplying] = useState(false);

  const [upload, setUpload] = useState(null);
  const [reading, setReading] = useState(false);
  const [fileError, setFileError] = useState("");
  // A password-protected PDF waiting for its password: { file, incorrect }.
  const [locked, setLocked] = useState(null);
  const [pdfPassword, setPdfPassword] = useState("");
  const [accountId, setAccountId] = useState("");
  const [fallbackCategory, setFallbackCategory] = useState("Other");
  const [preview, setPreview] = useState(null);
  const [previewing, setPreviewing] = useState(false);
  const [importError, setImportError] = useState("");
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState(null);
  // AI assistant: availability, per-row category choices (index in
  // parsed.rows → category), and what it last did.
  const [ai, setAi] = useState({ enabled: false, demo: false });
  const [choices, setChoices] = useState({});
  const [aiBusy, setAiBusy] = useState("");
  const [aiNote, setAiNote] = useState("");

  useEffect(() => {
    let cancelled = false;

    api
      .get("/ai/status")
      .then((res) => !cancelled && setAi(res.data))
      .catch(() => {});

    Promise.all([api.get("/rules"), api.get("/accounts")])
      .then(([rulesRes, accountsRes]) => {
        if (cancelled) return;
        setRules(rulesRes.data.items);
        setAccounts(accountsRes.data.items.filter((account) => !account.archived));
      })
      .catch(() => {
        if (!cancelled) setLoadError("We couldn’t load your rules. Refresh to try again.");
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  const parsed = useMemo(
    () => (upload ? buildRows(upload.records, upload.mapping) : { rows: [], badDates: [], skipped: 0 }),
    [upload]
  );

  const mapping = upload?.mapping || {};
  const splitColumns = mapping.debit !== null && mapping.debit !== undefined;
  const unsigned = upload?.mapping.unsigned || "EXPENSE";
  const hasAmountSource = [mapping.amount, mapping.debit, mapping.credit].some(
    (index) => index !== null && index !== undefined
  );
  const mappingReady = Boolean(upload) && mapping.date !== null && mapping.date !== undefined && hasAmountSource;

  function resetOutputs() {
    setPreview(null);
    setResult(null);
    setImportError("");
    setChoices({});
    setAiNote("");
  }

  // Rows as sent to the server, carrying any category picked in the preview.
  const withChoices = (rows, offset = 0) =>
    rows.map((row, i) => (choices[offset + i] ? { ...row, category: choices[offset + i].category } : row));

  // Cells sent to the AI for layout detection: Dates as text, numbers kept.
  const aiCell = (cell) =>
    cell instanceof Date ? cell.toISOString().slice(0, 10) : typeof cell === "number" ? cell : cell == null ? null : String(cell);

  async function aiReadLayout() {
    setAiBusy("map");
    setFileError("");
    try {
      const res = await api.post("/ai/map", { rows: upload.table.slice(0, 30).map((r) => r.slice(0, 20).map(aiCell)) });
      const m = res.data;
      const headerRow = Math.min(m.headerRow, upload.table.length - 2);
      const headers = upload.table[headerRow].map((h, i) => String(h ?? "").trim() || `Column ${i + 1}`);
      const split = m.debit !== null || m.credit !== null;
      setUpload((current) => ({
        ...current,
        headers,
        records: current.table.slice(headerRow + 1),
        skippedTop: headerRow,
        mapping: {
          date: m.date,
          description: m.description,
          amount: split ? null : m.amount,
          debit: split ? m.debit : null,
          credit: split ? m.credit : null,
          type: m.type,
          unsigned: m.unsigned,
        },
      }));
      resetOutputs();
      setAiNote("The AI assistant picked the columns below. Check them before previewing.");
    } catch (err) {
      setFileError(err.response?.data?.error || "The AI assistant couldn’t read that file.");
    } finally {
      setAiBusy("");
    }
  }

  async function aiSortCategories() {
    setAiBusy("sort");
    setImportError("");
    try {
      const next = {};
      let aiCount = 0;
      let ruleCount = 0;
      for (let start = 0; start < parsed.rows.length; start += CHUNK) {
        const batch = parsed.rows.slice(start, start + CHUNK);
        const res = await api.post("/ai/categorize", {
          rows: batch.map((r) => ({ description: r.description || "", type: r.type, amount: r.amount })),
          fallbackCategory,
        });
        res.data.items.forEach((item, i) => {
          if (item.source === "ai") {
            next[start + i] = { category: item.category, by: "ai" };
            aiCount += 1;
          } else if (item.source === "rule") {
            ruleCount += 1;
          }
        });
      }
      // Anything you picked by hand stays as you picked it.
      setChoices((current) => {
        const merged = { ...next };
        for (const [key, value] of Object.entries(current)) if (value.by === "you") merged[key] = value;
        return merged;
      });
      setAiNote(
        `The AI assistant sorted ${aiCount} row${aiCount === 1 ? "" : "s"}` +
          (ruleCount ? `; your rules handled ${ruleCount}` : "") +
          ". Change any category below before importing."
      );
    } catch (err) {
      setImportError(err.response?.data?.error || "The AI assistant couldn’t sort these rows.");
    } finally {
      setAiBusy("");
    }
  }

  function updateMapping(patch) {
    setUpload((current) => ({ ...current, mapping: { ...current.mapping, ...patch } }));
    resetOutputs();
  }

  function setAmountStyle(style) {
    if (style === "split") {
      updateMapping({
        amount: null,
        debit: mapping.debit ?? null,
        credit: mapping.credit ?? null,
      });
    } else {
      const unsignedDefault = upload
        ? suggestUnsigned(upload.records, mapping.amount ?? guessMapping(upload.headers).amount)
        : "EXPENSE";
      updateMapping({ debit: null, credit: null, amount: mapping.amount ?? null, unsigned: unsignedDefault });
    }
  }

  async function handleFile(event) {
    const file = event.target.files?.[0];
    setFileError("");
    setLocked(null);
    setPdfPassword("");
    resetOutputs();
    if (!file) return;
    try {
      await readFile(file);
    } finally {
      event.target.value = "";
    }
  }

  async function unlockPdf(event) {
    event.preventDefault();
    if (!locked || !pdfPassword) return;
    setFileError("");
    await readFile(locked.file, pdfPassword);
  }

  async function readFile(file, password) {
    setReading(true);
    try {
      const table = await readStatement(file, { password });
      setLocked(null);
      setPdfPassword("");
      // Skip any account-details lines above the real column headings.
      const headerIndex = findHeaderRow(table);
      const body = table.slice(headerIndex + 1);

      if (body.length < 1) {
        setUpload(null);
        setFileError("We couldn’t find any transactions in that file. It needs a row of column headings followed by the transactions.");
        return;
      }

      const headers = table[headerIndex].map((heading, index) => String(heading ?? "").trim() || `Column ${index + 1}`);
      const mapping = guessMapping(headers);
      // Based on this file's own amounts (it used to look at the previous upload).
      const unsigned = suggestUnsigned(body, mapping.amount);
      setUpload({ name: file.name, table, headers, records: body, skippedTop: headerIndex, mapping: { ...mapping, unsigned } });
    } catch (err) {
      setUpload(null);
      if (!(err instanceof UnsupportedFileError) && err?.name !== "PdfPasswordError") console.error("Statement read failed:", err);
      if (err?.name === "PdfPasswordError") {
        setLocked({ file, incorrect: err.incorrect });
        return;
      }
      setFileError(
        err instanceof UnsupportedFileError
          ? err.message
          : file.name.toLowerCase().endsWith(".pdf")
            ? "We couldn’t read that PDF. If your bank offers Excel or CSV, try that instead."
            : "We couldn’t read that file. Try saving it as .xlsx or CSV and upload it again."
      );
    } finally {
      setReading(false);
    }
  }

  function updateAmountColumn(index) {
    const unsignedDefault = upload
      ? suggestUnsigned(upload.records, index)
      : "EXPENSE";
    updateMapping({ amount: index, unsigned: unsignedDefault });
  }

  async function addRule(event) {
    event.preventDefault();
    setRuleError("");
    setAddingRule(true);

    try {
      await api.post("/rules", {
        match: ruleForm.match.trim(),
        category: ruleForm.category,
        type: ruleForm.type === "ANY" ? null : ruleForm.type,
      });
      setRuleForm((current) => ({ ...current, match: "" }));
      setReloadKey((key) => key + 1);
      notify("Rule added");
    } catch (err) {
      setRuleError(err.response?.data?.error || "Could not add that rule");
    } finally {
      setAddingRule(false);
    }
  }

  async function removeRule(rule) {
    try {
      await api.delete(`/rules/${rule.id}`);
      setRules((list) => list.filter((item) => item.id !== rule.id));
      notify("Rule removed");
    } catch {
      notify("Could not remove that rule");
    }
  }

  async function applyRules() {
    setApplying(true);
    try {
      const res = await api.post("/rules/apply", {});
      const updated = res.data.updated;
      notify(
        updated === 0 ? "Nothing left to recategorise" : `${updated} transaction${updated === 1 ? "" : "s"} recategorised`
      );
      setApplyOpen(false);
    } catch {
      notify("Could not apply the rules");
    } finally {
      setApplying(false);
    }
  }

  async function runPreview() {
    setImportError("");
    setPreviewing(true);
    try {
      const res = await api.post("/import", {
        rows: withChoices(parsed.rows.slice(0, PREVIEW_LIMIT)),
        accountId: accountId || null,
        fallbackCategory,
        dryRun: true,
      });
      setPreview(res.data);
    } catch (err) {
      setPreview(null);
      setImportError(err.response?.data?.error || "Could not preview that file");
    } finally {
      setPreviewing(false);
    }
  }

  async function runImport() {
    setImportError("");
    setImporting(true);

    const batches = [];
    for (let i = 0; i < parsed.rows.length; i += CHUNK) {
      batches.push(withChoices(parsed.rows.slice(i, i + CHUNK), i));
    }

    try {
      let imported = 0;
      let duplicates = 0;
      const totals = new Map();

      for (const rows of batches) {
        const res = await api.post("/import", {
          rows,
          accountId: accountId || null,
          fallbackCategory,
        });
        imported += res.data.imported;
        duplicates += res.data.duplicates;
        for (const entry of res.data.byCategory) {
          totals.set(entry.category, (totals.get(entry.category) || 0) + entry.count);
        }
      }

      setResult({
        imported,
        duplicates,
        total: parsed.rows.length,
        byCategory: [...totals.entries()]
          .map(([category, count]) => ({ category, count }))
          .sort((a, b) => b.count - a.count),
      });
      setUpload(null);
      setPreview(null);
      notify(
        imported === 0
          ? "Nothing new to import"
          : `${imported} transaction${imported === 1 ? "" : "s"} imported`
      );
    } catch (err) {
      setImportError(err.response?.data?.error || "The import stopped part way through");
    } finally {
      setImporting(false);
    }
  }

  const previewRows = preview?.preview?.slice(0, PREVIEW_ROWS) || [];

  return (
    <div>
      <div className="page-header">
        <h1 className="page-title">Import &amp; rules</h1>
        <div className="page-header-actions">
          <Link className="btn btn-secondary" to="/transactions">
            View transactions
          </Link>
        </div>
      </div>

      <Banner>{loadError}</Banner>

      <div className="panel">
        <div className="panel-head">
          <h2>Auto-categorise rules</h2>
        </div>
        <p className="muted">
          When a description contains one of your keywords, the transaction gets that category — on
          import and when you apply the rules to history.
        </p>

        <form className="rule-form" onSubmit={addRule}>
          <label className="import-field">
            <span>Keyword</span>
            <input
              type="text"
              value={ruleForm.match}
              onChange={(event) => setRuleForm((form) => ({ ...form, match: event.target.value }))}
              placeholder="e.g. Bolt"
              required
            />
          </label>

          <label className="import-field">
            <span>Only for</span>
            <select
              value={ruleForm.type}
              onChange={(event) => setRuleForm((f) => ({ ...f, type: event.target.value }))}
            >
              <option value="ANY">Income and expenses</option>
              <option value="EXPENSE">Expenses only</option>
              <option value="INCOME">Income only</option>
            </select>
          </label>

          <label className="import-field">
            <span>Category</span>
            <select
              value={ruleForm.category}
              onChange={(event) => setRuleForm((f) => ({ ...f, category: event.target.value }))}
            >
              {namesFor(ruleForm.type === "ANY" ? null : ruleForm.type, ruleForm.category).map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </label>

          <button className="btn btn-primary" type="submit" disabled={addingRule}>
            {addingRule ? "Adding…" : "Add rule"}
          </button>
        </form>

        {ruleError && (
          <div className="banner banner-error" role="alert">
            {ruleError}
          </div>
        )}

        {rules.length === 0 ? (
          <p className="muted">
            No rules yet. Add one like <strong>Bolt → Transport</strong> and every future import is
            sorted for you.
          </p>
        ) : (
          <ul className="rule-list">
            {rules.map((rule) => (
              <li className="rule-item" key={rule.id}>
                <code className="rule-keyword">{rule.match}</code>
                <span aria-hidden="true" className="rule-arrow">
                  →
                </span>
                <span className="rule-target">{rule.category}</span>
                {rule.type && <span className="badge">{rule.type === "INCOME" ? "Income" : "Expenses"} only</span>}
                <button className="link-btn" onClick={() => removeRule(rule)}>
                  Remove<span className="sr-only"> rule for {rule.match}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        <p className="import-hint">
          <button
            className="btn btn-secondary"
            type="button"
            disabled={rules.length === 0}
            onClick={() => setApplyOpen(true)}
          >
            Clean up my “{fallbackCategory}” transactions
          </button>
          <span className="muted">
            Rewrites transactions that are still in <strong>{fallbackCategory}</strong> and leaves
            everything you categorised yourself untouched.
          </span>
        </p>
      </div>

      <div className="panel" style={{ marginTop: 24 }}>
        <div className="panel-head">
          <h2>Import a statement</h2>
          {accounts.length > 0 && (
            <Link className="link-arrow" to="/accounts">
              Accounts →
            </Link>
          )}
        </div>

        <p className="muted">
          Download a statement from your bank or wallet app as <strong>PDF</strong>,{" "}
          <strong>Excel (.xlsx)</strong> or <strong>CSV</strong>, then choose the file. Nothing is saved until you look the preview
          over and press import.
        </p>

        <label className="import-field">
          <span>Statement file</span>
          <input
            type="file"
            accept=".pdf,.csv,.xlsx,.xls,.txt,application/pdf,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
            onChange={handleFile}
            disabled={reading}
          />
        </label>
        {reading && <p className="muted">Reading your statement…</p>}

        {locked && !reading && (
          <form className="import-unlock" onSubmit={unlockPdf}>
            <p>
              <strong>{locked.file.name}</strong> is protected with a password.{" "}
              {locked.incorrect
                ? "That password didn’t work. Try again."
                : "Banks often use your account number, date of birth, or a code sent with the email."}
            </p>
            <div className="import-unlock-row">
              <input
                type="password"
                value={pdfPassword}
                onChange={(e) => setPdfPassword(e.target.value)}
                placeholder="PDF password"
                aria-label="PDF password"
                autoComplete="off"
                autoFocus
              />
              <button type="submit" className="btn btn-primary" disabled={!pdfPassword}>
                Open
              </button>
            </div>
            <p className="muted small">The password is only used here, on your phone, to open the file. It isn’t sent or saved.</p>
          </form>
        )}

        <Banner>{fileError}</Banner>

        {upload && (
          <>
            <p className="import-file">
              <strong>{upload.name}</strong> · {upload.records.length} row
              {upload.records.length === 1 ? "" : "s"} read
              {upload.skippedTop > 0 &&
                ` · skipped ${upload.skippedTop} line${upload.skippedTop === 1 ? "" : "s"} of account details at the top`}
              {parsed.badDates.length > 0 && ` · ${parsed.badDates.length} with an unreadable date`}
              {parsed.skipped > 0 && ` · ${parsed.skipped} without an amount`}
            </p>

            {ai.enabled && (
              <div className={`ai-callout${!mappingReady || parsed.rows.length === 0 ? " is-needed" : ""}`}>
                <span>
                  {!mappingReady || parsed.rows.length === 0
                    ? "Couldn’t work out this statement’s columns?"
                    : "Columns look wrong?"}
                </span>
                <button type="button" className="btn btn-secondary btn-small" onClick={aiReadLayout} disabled={Boolean(aiBusy)}>
                  <IconSparkle width={15} height={15} />
                  {aiBusy === "map" ? "Reading…" : "Let AI read the columns"}
                </button>
              </div>
            )}
            {aiNote && <p className="ai-note">{aiNote}</p>}

            <div className="import-map">
              <ColumnSelect
                label="Date column"
                value={mapping.date}
                onChange={(value) => updateMapping({ date: value })}
                headers={upload.headers}
              />
              <ColumnSelect
                label="Description column"
                value={mapping.description}
                onChange={(value) => updateMapping({ description: value })}
                headers={upload.headers}
              />

              <label className="import-field">
                <span>Amount columns</span>
                <select value={splitColumns ? "split" : "single"} onChange={(event) => setAmountStyle(event.target.value)}>
                  <option value="single">One amount column</option>
                  <option value="split">Separate debit and credit</option>
                </select>
              </label>

              {splitColumns ? (
                <>
                  <ColumnSelect
                    label="Debit column"
                    value={mapping.debit}
                    onChange={(value) => updateMapping({ debit: value })}
                    headers={upload.headers}
                  />
                  <ColumnSelect
                    label="Credit column"
                    value={mapping.credit}
                    onChange={(value) => updateMapping({ credit: value })}
                    headers={upload.headers}
                  />
                </>
              ) : (
                <ColumnSelect
                  label="Amount column"
                  value={mapping.amount}
                  onChange={(value) => updateAmountColumn(value)}
                  headers={upload.headers}
                />
              )}

              {!splitColumns && hasAmountSource && mapping.amount !== null && (
                <label className="import-field">
                  <span>Treat unsigned amounts as</span>
                  <select
                    value={unsigned}
                    onChange={(event) => updateMapping({ unsigned: event.target.value })}
                  >
                    <option value="EXPENSE">Expenses</option>
                    <option value="INCOME">Income</option>
                  </select>
                </label>
              )}

              <ColumnSelect
                label="Type column"
                value={mapping.type}
                onChange={(value) => updateMapping({ type: value })}
                headers={upload.headers}
              />

              <label className="import-field">
                <span>Account</span>
                <select value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                  <option value="">No account</option>
                  {accounts.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="import-field">
                <span>Category when no rule matches</span>
                <select value={fallbackCategory} onChange={(event) => setFallbackCategory(event.target.value)}>
                  {namesFor(null, fallbackCategory).map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="import-actions">
              <button
                className="btn btn-secondary"
                onClick={runPreview}
                disabled={!mappingReady || previewing || parsed.rows.length === 0}
              >
                {previewing ? "Checking…" : "Preview"}
              </button>
              <span className="muted">
                {parsed.rows.length} transaction{parsed.rows.length === 1 ? "" : "s"} ready
              </span>
            </div>

            <Banner>{importError}</Banner>

            {preview && (
              <>
                <p className="import-summary">
                  <strong>{preview.ready}</strong> will be imported
                  {preview.duplicates > 0 && ` · ${preview.duplicates} already recorded`}
                  {preview.total > PREVIEW_LIMIT && ` · showing the first ${PREVIEW_LIMIT} of ${preview.total}`}
                </p>

                {ai.enabled ? (
                  <div className="ai-callout">
                    <span>Let AI pick categories for rows your rules don’t cover.</span>
                    <button type="button" className="btn btn-secondary btn-small" onClick={aiSortCategories} disabled={Boolean(aiBusy)}>
                      <IconSparkle width={15} height={15} />
                      {aiBusy === "sort" ? "Sorting…" : "Sort categories with AI"}
                    </button>
                  </div>
                ) : (
                  ai.demo && <p className="muted">Sorting categories with AI is available on your own account.</p>
                )}

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">Date</th>
                        <th scope="col">Description</th>
                        <th scope="col">Amount</th>
                        <th scope="col">Category</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewRows.map((row, index) => (
                        <tr key={`${row.date}-${index}`} className={row.duplicate ? "row-skipped" : undefined}>
                          <td>{row.date}</td>
                          <td>{row.description || "—"}</td>
                          <td className={row.type === "INCOME" ? "amount-positive" : "amount-negative"}>
                            {row.type === "INCOME" ? "+" : "−"}
                            {formatMoney(row.amount, currency)}
                          </td>
                          <td>
                            {row.duplicate ? (
                              row.category
                            ) : (
                              <select
                                className="row-category"
                                aria-label={`Category for ${row.description || "this row"}`}
                                value={choices[index]?.category ?? row.category}
                                onChange={(event) =>
                                  setChoices((current) => ({ ...current, [index]: { category: event.target.value, by: "you" } }))
                                }
                              >
                                {namesFor(row.type, choices[index]?.category ?? row.category).map((name) => (
                                  <option key={name} value={name}>
                                    {name}
                                  </option>
                                ))}
                              </select>
                            )}
                            {choices[index]?.by === "ai" && <span className="badge badge-ai">AI</span>}
                            {!choices[index] && row.matchedBy && <span className="badge">“{row.matchedBy}”</span>}
                            {row.duplicate && <span className="badge">Already recorded</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <p className="banner-note">
                  The preview shows the first {Math.min(PREVIEW_ROWS, preview.preview.length)} rows of{" "}
                  {preview.total}.
                </p>

                <div className="import-actions">
                  <button
                    className="btn btn-primary"
                    onClick={runImport}
                    disabled={importing || preview.ready === 0}
                  >
                    {importing ? "Importing…" : `Import ${preview.ready} transaction${preview.ready === 1 ? "" : "s"}`}
                  </button>
                </div>
              </>
            )}
          </>
        )}

        {result && (
          <div className="import-result">
            <p>
              <strong>{result.imported}</strong> imported
              {result.duplicates > 0 && ` · ${result.duplicates} skipped as already recorded`}
            </p>
            {result.byCategory.length > 0 && (
              <ul className="import-chips">
                {result.byCategory.map((entry) => (
                  <li key={entry.category} className="badge">
                    {entry.category} · {entry.count}
                  </li>
                ))}
              </ul>
            )}
            <Link className="link-arrow" to="/transactions">
              See them in Transactions →
            </Link>
          </div>
        )}
      </div>

      {applyOpen && (
        <ConfirmDialog
          title="Apply your rules"
          confirmLabel="Apply rules"
          busy={applying}
          onConfirm={applyRules}
          onCancel={() => setApplyOpen(false)}
        >
          <p>
            Transactions still sitting in <strong>{fallbackCategory}</strong> will be recategorised
            using your {rules.length} rule{rules.length === 1 ? "" : "s"}. Anything you categorised
            yourself is left alone, and transfers are never touched.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

export default Import;
