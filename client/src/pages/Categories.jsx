import { useState } from "react";
import api from "../api";
import { useCategories } from "../context/CategoriesContext";
import Banner from "../components/Banner";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";

const SWATCHES = [
  "#16a34a", "#0d9488", "#0284c7", "#2563eb", "#4f46e5", "#7c3aed",
  "#a78bfa", "#db2777", "#e11d48", "#d97706", "#65a30d", "#64748b",
];

const KINDS = [
  { value: "EXPENSE", label: "Expense" },
  { value: "INCOME", label: "Income" },
  { value: "BOTH", label: "Both" },
];

const GROUPS = [
  { kind: "EXPENSE", title: "Expenses" },
  { kind: "INCOME", title: "Income" },
  { kind: "BOTH", title: "Income and expenses" },
];

function plural(count, word) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function usageText(usage) {
  const parts = [];
  if (usage.transactions) parts.push(plural(usage.transactions, "transaction"));
  if (usage.budgets) parts.push(plural(usage.budgets, "budget"));
  if (usage.rules) parts.push(plural(usage.rules, "rule"));
  return parts.length ? parts.join(" · ") : "Not used yet";
}

const inUse = (usage) => usage.transactions + usage.budgets + usage.rules > 0;
// Matches the server: the import/rules catch-all can only be recoloured.
const isProtected = (category) => category.name.toLowerCase() === "other";

function listJoin(parts) {
  if (parts.length < 2) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

function SwatchPicker({ value, onChange }) {
  return (
    <div className="swatches" role="radiogroup" aria-label="Colour">
      {SWATCHES.map((color) => (
        <button
          key={color}
          type="button"
          role="radio"
          aria-checked={value === color}
          aria-label={color}
          className={`swatch${value === color ? " is-active" : ""}`}
          style={{ "--swatch": color }}
          onClick={() => onChange(color)}
        />
      ))}
    </div>
  );
}

function KindPicker({ value, onChange }) {
  return (
    <div className="kind-picker" role="radiogroup" aria-label="Used for">
      {KINDS.map((kind) => (
        <button
          key={kind.value}
          type="button"
          role="radio"
          aria-checked={value === kind.value}
          className={`kind-option${value === kind.value ? " is-active" : ""}`}
          onClick={() => onChange(kind.value)}
        >
          {kind.label}
        </button>
      ))}
    </div>
  );
}

function Categories() {
  const { categories, editable, loaded, reload } = useCategories();
  const { notify } = useToast();
  const [draft, setDraft] = useState({ name: "", kind: "EXPENSE", color: SWATCHES[9] });
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState("");
  const [editing, setEditing] = useState(null);
  const [editError, setEditError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [busyId, setBusyId] = useState(null);

  const active = categories.filter((c) => !c.archived);
  const archived = categories.filter((c) => c.archived);

  async function handleAdd(e) {
    e.preventDefault();
    setAddError("");
    setAdding(true);
    try {
      await api.post("/categories", { ...draft, name: draft.name.trim() });
      await reload();
      notify(`Added “${draft.name.trim()}”`);
      setDraft((d) => ({ ...d, name: "" }));
    } catch (err) {
      setAddError(err.response?.data?.error || "Could not add that category");
    } finally {
      setAdding(false);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    setEditError("");
    setSaving(true);
    try {
      const { id, name, kind, color } = editing;
      await api.put(`/categories/${id}`, { name: name.trim(), kind, color });
      await reload();
      notify("Category saved");
      setEditing(null);
    } catch (err) {
      setEditError(err.response?.data?.error || "Could not save that category");
    } finally {
      setSaving(false);
    }
  }

  async function setArchived(category, value) {
    setBusyId(category.id);
    try {
      await api.put(`/categories/${category.id}`, { archived: value });
      await reload();
      notify(value ? `Archived “${category.name}”` : `Restored “${category.name}”`);
    } catch (err) {
      notify(err.response?.data?.error || "Something went wrong", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function confirmDelete() {
    setBusyId(pendingDelete.id);
    try {
      await api.delete(`/categories/${pendingDelete.id}`);
      await reload();
      notify(`Deleted “${pendingDelete.name}”`);
      setPendingDelete(null);
    } catch (err) {
      notify(err.response?.data?.error || "Could not delete that category", "error");
    } finally {
      setBusyId(null);
    }
  }

  function Row({ category }) {
    return (
      <li className="category-row">
        <span className="category-dot" style={{ background: category.color }} aria-hidden="true" />
        <span className="category-text">
          <span className="category-name">
            {category.name}
            {isProtected(category) && <span className="badge category-default">Catch-all</span>}
          </span>
          <span className="category-usage">{usageText(category.usage)}</span>
        </span>
        {editable && (
          <span className="category-actions">
            {!category.archived && (
              <button
                type="button"
                className="btn btn-secondary btn-small"
                onClick={() => {
                  setEditError("");
                  setEditing({ ...category });
                }}
              >
                Edit
              </button>
            )}
            {!isProtected(category) && (
              <button
                type="button"
                className="btn btn-secondary btn-small"
                disabled={busyId === category.id}
                onClick={() => setArchived(category, !category.archived)}
              >
                {category.archived ? "Restore" : "Archive"}
              </button>
            )}
            {!inUse(category.usage) && !isProtected(category) && (
              <button
                type="button"
                className="btn btn-danger-outline btn-small"
                disabled={busyId === category.id}
                onClick={() => setPendingDelete(category)}
              >
                Delete
              </button>
            )}
          </span>
        )}
      </li>
    );
  }

  return (
    <div className="categories-page">
      <h1 className="page-title">Categories</h1>
      <p className="page-intro">
        Add your own categories, or rename and recolour the starter ones. Renaming a category
        updates every transaction, budget and rule that uses it.
      </p>

      {loaded && !editable && (
        <Banner tone="info">
          Categories can’t be edited yet because the database hasn’t been updated for this
          feature. It updates automatically on the next production deploy of the API. Until
          then, the starter categories keep working as before.
        </Banner>
      )}

      {editable && (
        <form className="panel category-add" onSubmit={handleAdd}>
          <h2 className="panel-title">New category</h2>
          {addError && (
            <div className="banner banner-error" role="alert" style={{ marginBottom: 0 }}>
              {addError}
            </div>
          )}
          <label className="field">
            Name
            <input
              value={draft.name}
              onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
              placeholder="e.g. Data & airtime"
              maxLength={40}
              required
            />
          </label>
          <div className="field">
            <span>Used for</span>
            <KindPicker value={draft.kind} onChange={(kind) => setDraft((d) => ({ ...d, kind }))} />
          </div>
          <div className="field">
            <span>Colour</span>
            <SwatchPicker value={draft.color} onChange={(color) => setDraft((d) => ({ ...d, color }))} />
          </div>
          <div>
            <button className="btn btn-primary" type="submit" disabled={adding || !draft.name.trim()}>
              {adding ? "Adding…" : "Add category"}
            </button>
          </div>
        </form>
      )}

      {GROUPS.map(({ kind, title }) => {
        const list = active.filter((c) => c.kind === kind);
        if (list.length === 0) return null;
        return (
          <section key={kind} className="panel category-group">
            <h2 className="panel-title">
              {title} <span className="category-count">{list.length}</span>
            </h2>
            <ul className="category-list">
              {list.map((category) => (
                <Row key={category.id} category={category} />
              ))}
            </ul>
          </section>
        );
      })}

      {archived.length > 0 && (
        <details className="panel category-group category-archived">
          <summary className="panel-title">
            Archived <span className="category-count">{archived.length}</span>
          </summary>
          <p className="category-note">
            Archived categories are hidden from new entries but stay on your past transactions.
          </p>
          <ul className="category-list">
            {archived.map((category) => (
              <Row key={category.id} category={category} />
            ))}
          </ul>
        </details>
      )}

      {editing && (
        <Modal title={`Edit “${categories.find((c) => c.id === editing.id)?.name}”`} onClose={() => setEditing(null)}>
          <form className="modal-form" onSubmit={handleSave}>
            {editError && <div className="banner banner-error" role="alert">{editError}</div>}
            {isProtected(editing) ? (
              <p className="category-note">
                “Other” is where imports and rules put anything they can’t match, so only its
                colour can change.
              </p>
            ) : (
              <>
                <label className="field">
                  Name
                  <input
                    value={editing.name}
                    onChange={(e) => setEditing((c) => ({ ...c, name: e.target.value }))}
                    maxLength={40}
                    required
                  />
                </label>
                <div className="field">
                  <span>Used for</span>
                  <KindPicker value={editing.kind} onChange={(kind) => setEditing((c) => ({ ...c, kind }))} />
                </div>
              </>
            )}
            <div className="field">
              <span>Colour</span>
              <SwatchPicker value={editing.color} onChange={(color) => setEditing((c) => ({ ...c, color }))} />
            </div>
            {inUse(editing.usage) && !isProtected(editing) && (
              <p className="category-note">
                Renaming also updates {listJoin(usageText(editing.usage).split(" · "))}.
              </p>
            )}
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>
                Cancel
              </button>
              <button type="submit" className="btn btn-primary" disabled={saving || !editing.name.trim()}>
                {saving ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Delete category"
          message={`“${pendingDelete.name}” isn’t used anywhere, so deleting it won’t change any of your records.`}
          confirmLabel="Delete"
          busy={busyId === pendingDelete.id}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}

export default Categories;
