// Net worth (roadmap 2b.1): what you own minus what you owe, now and at the
// end of each past month, rebuilt from opening balances and transactions.
//
// An account counts as an asset while its balance is positive and as a
// liability while it's negative (loans, credit cards you owe on).

const monthEnd = (year, month) => new Date(year, month + 1, 0, 23, 59, 59, 999);

// accounts: [{ id, name, type, openingBalance, createdAt }]
// transactions: [{ accountId, type, amount, date }] — transfers included,
// because they move money between accounts.
export function buildNetWorth(accounts, transactions, { months = 12, now = new Date() } = {}) {
  const byAccount = new Map(accounts.map((a) => [a.id, []]));
  for (const t of transactions) {
    const list = byAccount.get(t.accountId);
    if (!list) continue;
    const signed = (t.type === "INCOME" ? 1 : -1) * Number(t.amount);
    list.push({ time: new Date(t.date).getTime(), signed });
  }

  // When each account starts counting: its creation, or its first
  // transaction if older records were imported into it.
  const starts = new Map();
  for (const account of accounts) {
    const list = byAccount.get(account.id).sort((a, b) => a.time - b.time);
    const created = new Date(account.createdAt).getTime();
    starts.set(account.id, Math.min(created, list.length ? list[0].time : created));
  }

  const balanceAt = (account, time) => {
    if (time < starts.get(account.id)) return null;
    let balance = Number(account.openingBalance);
    for (const row of byAccount.get(account.id)) {
      if (row.time > time) break;
      balance += row.signed;
    }
    return balance;
  };

  const snapshot = (time) => {
    let assets = 0;
    let liabilities = 0;
    let any = false;
    for (const account of accounts) {
      const balance = balanceAt(account, time);
      if (balance === null) continue;
      any = true;
      if (balance >= 0) assets += balance;
      else liabilities -= balance;
    }
    const round = (n) => Math.round(n * 100) / 100;
    return { any, assets: round(assets), liabilities: round(liabilities), netWorth: round(assets - liabilities) };
  };

  const history = [];
  for (let i = months - 1; i >= 0; i -= 1) {
    const point = new Date(now.getFullYear(), now.getMonth() - i, 1);
    // The current month uses every transaction, matching the Accounts page
    // (which also counts entries dated later today or in the future).
    const snap = snapshot(i === 0 ? Infinity : monthEnd(point.getFullYear(), point.getMonth()).getTime());
    if (!snap.any && history.length === 0) continue; // trim months before any account existed
    history.push({
      month: `${point.getFullYear()}-${String(point.getMonth() + 1).padStart(2, "0")}`,
      assets: snap.assets,
      liabilities: snap.liabilities,
      netWorth: snap.netWorth,
    });
  }

  const current = snapshot(Infinity);
  const previous = history.length >= 2 ? history[history.length - 2] : null;

  return {
    current: { assets: current.assets, liabilities: current.liabilities, netWorth: current.netWorth },
    changeSinceLastMonth: previous ? Math.round((current.netWorth - previous.netWorth) * 100) / 100 : null,
    history,
    accounts: accounts
      .map((account) => {
        const balance = balanceAt(account, Infinity) ?? Number(account.openingBalance);
        return {
          id: account.id,
          name: account.name,
          type: account.type,
          balance: Math.round(balance * 100) / 100,
          side: balance < 0 ? "liability" : "asset",
        };
      })
      .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance)),
  };
}
