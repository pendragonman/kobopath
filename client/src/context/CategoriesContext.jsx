import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import api from "../api";
import { CATEGORIES as FALLBACK_NAMES } from "../categories";

const CategoriesContext = createContext(null);

// Used until the list loads, or if it can't be loaded.
const FALLBACK = FALLBACK_NAMES.map((name) => ({
  id: name,
  name,
  kind: ["Salary", "Freelance", "Investment"].includes(name) ? "INCOME" : name === "Other" ? "BOTH" : "EXPENSE",
  color: "#64748b",
  archived: false,
  usage: { transactions: 0, budgets: 0, rules: 0 },
}));

const fits = (category, type) => !type || category.kind === "BOTH" || category.kind === type;

// The signed-in user's categories, shared by every page in the app shell.
export function CategoriesProvider({ children }) {
  const [categories, setCategories] = useState(FALLBACK);
  const [editable, setEditable] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const reload = useCallback(async () => {
    try {
      const res = await api.get("/categories");
      setCategories(res.data.items);
      setEditable(res.data.editable);
    } catch {
      // Keep whatever we had; pickers still work with the fallback list.
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const value = useMemo(() => {
    const byName = new Map(categories.map((c) => [c.name, c]));
    return {
      categories,
      editable,
      loaded,
      reload,
      // Names to offer for a transaction/budget/rule of `type`. `keep` is the
      // value already selected, so editing an old record never drops a
      // category that has since been archived or doesn't match the type.
      namesFor(type, keep) {
        const names = categories.filter((c) => !c.archived && fits(c, type)).map((c) => c.name);
        if (keep && !names.includes(keep)) names.unshift(keep);
        return names;
      },
      allNames: categories.map((c) => c.name),
      colorOf: (name) => byName.get(name)?.color,
    };
  }, [categories, editable, loaded, reload]);

  return <CategoriesContext.Provider value={value}>{children}</CategoriesContext.Provider>;
}

export function useCategories() {
  return useContext(CategoriesContext);
}
