import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  PieChart,
  Pie,
  Cell,
  Label,
  Tooltip,
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Legend,
} from "recharts";
import api from "../api";
import { useCategories } from "../context/CategoriesContext";
import { useAuth } from "../context/AuthContext";
import { formatMoney, formatCompact, MONTH_NAMES, notInFuture, dueLabel } from "../format";
import Banner from "../components/Banner";
import SafeToSpend from "../components/SafeToSpend";
import Insights from "../components/Insights";
import { IconWallet, IconArrowUp, IconArrowDown, IconPiggyBank, IconRepeat } from "../components/icons";

const COLORS = ["#7c3aed", "#0d9488", "#d97706", "#a78bfa", "#3b82f6", "#fbbf24", "#db2777"];

function Dashboard() {
  const { colorOf } = useCategories();
  const { user } = useAuth();
  const [summary, setSummary] = useState(null);
  const [accounts, setAccounts] = useState(null);
  const [byCategory, setByCategory] = useState([]);
  const [trend, setTrend] = useState([]);
  const [recent, setRecent] = useState([]);
  const [upcoming, setUpcoming] = useState(null);
  // Bumped when the money assistant changes a transaction, to reload.
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const reload = () => setVersion((v) => v + 1);
    window.addEventListener("kobopath:transactions-changed", reload);
    return () => window.removeEventListener("kobopath:transactions-changed", reload);
  }, []);

  // Loaded separately so a problem here never blanks the whole dashboard.
  useEffect(() => {
    let cancelled = false;
    api
      .get("/recurring")
      .then((res) => {
        if (cancelled) return;
        const items = res.data.items;
        setUpcoming({ any: items.length > 0, soon: items.filter((i) => i.daysUntil <= 14).slice(0, 4) });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [version]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const now = new Date();
    const month = now.getMonth() + 1;
    const year = now.getFullYear();
    let cancelled = false;

    Promise.all([
      api.get("/reports/summary", { params: { month, year } }),
      api.get("/reports/by-category", { params: { month, year, type: "EXPENSE" } }),
      api.get("/reports/trend", { params: { year } }),
      api.get("/transactions", { params: { page: 1, pageSize: 5 } }),
      api.get("/accounts"),
    ])
      .then(([summaryRes, categoryRes, trendRes, recentRes, accountsRes]) => {
        if (cancelled) return;
        setSummary(summaryRes.data);
        setAccounts(accountsRes.data);
        setByCategory(categoryRes.data.items);
        setTrend(
          trendRes.data.items.filter(notInFuture(year)).map((m) => ({
            name: MONTH_NAMES[m.month - 1].slice(0, 3),
            Income: m.income,
            Expenses: m.expenses,
          }))
        );
        setRecent(recentRes.data.items);
      })
      .catch(() => {
        if (!cancelled) {
          setError("We couldn’t load your dashboard. Check your connection and try again.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [version]);

  const currency = user?.currency || "NGN";
  const totalSpent = byCategory.reduce((sum, c) => sum + c.total, 0);
  const topCategory = byCategory[0]?.category || "";
  const year = new Date().getFullYear();

  // Once accounts exist, their balances are the truest "total balance".
  const hasAccounts = Boolean(accounts?.items?.length);
  const totalBalance = hasAccounts ? accounts.totalBalance : summary?.totalBalance;
  const activeAccounts = (accounts?.items || []).filter((a) => !a.archived);

  // Shimmer only while the first load is in flight — a failed load shows a dash.
  const statsLoading = loading && !summary;
  const statClass = `stat-card-value${statsLoading ? " skeleton" : ""}`;
  const statValue = (amount) => {
    if (summary) return formatMoney(amount, currency);
    return statsLoading ? "₦0,000.00" : "—";
  };

  const pieLabel = byCategory.length
    ? `Spending by category: ${byCategory
        .map((c) => `${c.category} ${formatMoney(c.total, currency)}`)
        .join(", ")}`
    : "No expenses recorded this month";

  return (
    <div>
      <h1 className="page-title">Dashboard</h1>

      <Banner>{error}</Banner>

      <SafeToSpend key={version} currency={currency} />
      <Insights key={`insights-${version}`} currency={currency} />

      <div className="stat-cards">
        <div className="stat-card-lg">
          <span className="stat-card-icon">
            <IconWallet />
          </span>
          <span className="stat-card-label">
            {hasAccounts ? (
              <Link className="stat-link" to="/net-worth">
                Net worth →
              </Link>
            ) : (
              "Total Balance"
            )}
          </span>
          <span className={statClass}>{statValue(totalBalance)}</span>
        </div>
        <div className="stat-card-lg stat-positive">
          <span className="stat-card-icon">
            <IconArrowUp />
          </span>
          <span className="stat-card-label">Income (this month)</span>
          <span className={statClass}>{statValue(summary?.income)}</span>
        </div>
        <div className="stat-card-lg stat-negative">
          <span className="stat-card-icon">
            <IconArrowDown />
          </span>
          <span className="stat-card-label">Expenses (this month)</span>
          <span className={statClass}>{statValue(summary?.expenses)}</span>
        </div>
        <div className="stat-card-lg stat-savings">
          <span className="stat-card-icon">
            <IconPiggyBank />
          </span>
          <span className="stat-card-label">Total Savings</span>
          <span className={statClass}>{statValue(summary?.savingsTotal)}</span>
        </div>
      </div>

      <div className="dashboard-grid">
        <div className="panel">
          <h2>Spending by Category</h2>
          {byCategory.length === 0 ? (
            <p className="empty-state">
              No expenses recorded this month yet.
              <Link className="btn btn-primary" to="/transactions">
                + Add a transaction
              </Link>
            </p>
          ) : (
            /* Recharts stamps role="img" on every slice without a name, so the
               graphic is hidden and the labelled wrapper carries the summary. */
            <div role="img" aria-label={pieLabel}>
              <div aria-hidden="true">
                <ResponsiveContainer width="100%" height={280}>
                  <PieChart>
                    <Pie
                      data={byCategory}
                      dataKey="total"
                      nameKey="category"
                      innerRadius={60}
                      outerRadius={100}
                      paddingAngle={2}
                      rootTabIndex={-1}
                    >
                      {byCategory.map((entry, i) => (
                        <Cell key={i} fill={colorOf(entry.category) || COLORS[i % COLORS.length]} />
                      ))}
                      <Label
                        position="center"
                        content={({ viewBox }) => {
                          const { cx, cy } = viewBox;
                          return (
                            <text x={cx} y={cy} textAnchor="middle">
                              <tspan
                                x={cx}
                                dy="-0.2em"
                                fontSize="20"
                                fontWeight="700"
                                fill="var(--text-h)"
                              >
                                {formatMoney(totalSpent, currency)}
                              </tspan>
                              <tspan x={cx} dy="1.5em" fontSize="12" fill="var(--text)">
                                {topCategory}
                              </tspan>
                            </text>
                          );
                        }}
                      />
                    </Pie>
                    <Tooltip
                      formatter={(value) => formatMoney(value, currency)}
                      itemStyle={{ color: "var(--text-h)" }}
                    />
                    <Legend />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}
        </div>

        <div className="panel">
          <h2>Income vs Expenses ({year})</h2>
          <div role="img" aria-label={`Income and expenses by month for ${year}`}>
            <ResponsiveContainer width="100%" height={280}>
              <AreaChart data={trend}>
                <defs>
                  <linearGradient id="incomeGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#22c55e" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#22c55e" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="expensesGradient" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#ef4444" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#ef4444" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                <XAxis dataKey="name" stroke="var(--text)" fontSize={12} />
                <YAxis
                  stroke="var(--text)"
                  fontSize={12}
                  width={72}
                  tickFormatter={(value) => formatCompact(value, currency)}
                />
                <Tooltip formatter={(value) => formatMoney(value, currency)} />
                <Legend />
                <Area
                  type="monotone"
                  dataKey="Income"
                  stroke="#22c55e"
                  fill="url(#incomeGradient)"
                />
                <Area
                  type="monotone"
                  dataKey="Expenses"
                  stroke="#ef4444"
                  fill="url(#expensesGradient)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {upcoming?.any && (
        <div className="panel" style={{ marginTop: 24 }}>
          <div className="panel-head">
            <h2>Coming up</h2>
            <Link className="link-arrow" to="/recurring">
              All recurring →
            </Link>
          </div>
          {upcoming.soon.length === 0 ? (
            <p className="muted-note">Nothing due in the next two weeks.</p>
          ) : (
            <ul className="activity-list">
              {upcoming.soon.map((item) => (
                <li className="activity-item" key={item.id}>
                  <span className={`activity-icon ${item.type === "INCOME" ? "income" : "expense"}`}>
                    <IconRepeat width={16} height={16} />
                  </span>
                  <div className="activity-desc">
                    <strong>{item.name}</strong>
                    <span className={item.overdue ? "recurring-late" : ""}>
                      {dueLabel(item.daysUntil)} · {item.cadenceLabel}
                    </span>
                  </div>
                  <span className={item.type === "INCOME" ? "amount-positive" : "amount-negative"}>
                    {item.type === "INCOME" ? "+" : "-"}
                    {formatMoney(item.amount, currency)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="panel" style={{ marginTop: 24 }}>
        <div className="panel-head">
          <h2>Accounts</h2>
          <Link className="link-arrow" to="/accounts">
            {activeAccounts.length ? "Manage →" : "Set up accounts →"}
          </Link>
        </div>

        {activeAccounts.length === 0 ? (
          <p className="empty-state">
            Track balances per bank, cash or wallet account, and move money between them without
            skewing your reports.
            <Link className="btn btn-primary" to="/accounts">
              + Add an account
            </Link>
          </p>
        ) : (
          <ul className="activity-list">
            {activeAccounts.map((account) => (
              <li className="activity-item" key={account.id}>
                <span className="activity-icon">
                  <IconWallet width={16} height={16} />
                </span>
                <div className="activity-desc">
                  <strong>{account.name}</strong>
                  <span>{account.type.charAt(0) + account.type.slice(1).toLowerCase()}</span>
                </div>
                <span className={account.balance < 0 ? "amount-negative" : "amount-positive"}>
                  {formatMoney(account.balance, currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="panel" style={{ marginTop: 24 }}>
        <div className="panel-head">
          <h2>Recent activity</h2>
          <Link className="link-arrow" to="/transactions">
            View all →
          </Link>
        </div>

        {recent.length === 0 ? (
          <p className="empty-state">
            Nothing logged yet.
            <Link className="btn btn-primary" to="/transactions">
              + Add transaction
            </Link>
          </p>
        ) : (
          <ul className="activity-list">
            {recent.map((t) => (
              <li className="activity-item" key={t.id}>
                <span className={`activity-icon ${t.type === "INCOME" ? "income" : "expense"}`}>
                  {t.type === "INCOME" ? (
                    <IconArrowUp width={16} height={16} />
                  ) : (
                    <IconArrowDown width={16} height={16} />
                  )}
                </span>
                <div className="activity-desc">
                  <strong>{t.merchant || t.description || t.category}</strong>
                  <span>
                    {t.category} · {t.date.slice(0, 10)}
                  </span>
                </div>
                <span className={t.type === "INCOME" ? "amount-positive" : "amount-negative"}>
                  {t.type === "INCOME" ? "+" : "-"}
                  {formatMoney(t.amount, currency)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export default Dashboard;
