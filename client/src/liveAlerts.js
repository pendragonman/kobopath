import { useEffect } from "react";
import api from "./api";
import { useToast } from "./components/Toast";
import { formatMoney } from "./format";

// Bank alerts arrive on the server while KoboPath is open. Ask for new ones
// when the page is looked at again and every 20 seconds while it's on screen;
// when there are some, say so and refresh whatever is showing.
const EVERY_MS = 20 * 1000;

export function useLiveAlerts(user) {
  const { notify } = useToast();
  const id = user && !user.demo ? user.id : null;
  const currency = user?.currency || "NGN";

  useEffect(() => {
    if (!id) return undefined;
    let since = null;
    let busy = false;
    let stopped = false;

    async function check() {
      if (busy || document.visibilityState !== "visible") return;
      busy = true;
      try {
        const { data } = await api.get("/alerts/new", { params: since ? { since } : {} });
        if (stopped) return;
        since = data.now;
        if (data.items.length) {
          const [a] = data.items;
          notify(
            data.items.length === 1
              ? `${a.type === "INCOME" ? "Money in" : "Money out"}: ${formatMoney(a.amount, currency)}${a.merchant || a.description ? ` · ${a.merchant || a.description}` : ""}`
              : `${data.items.length} new transactions added`
          );
          window.dispatchEvent(new Event("kobopath:transactions-changed"));
        }
      } catch {
        // offline or signed out: the next check tries again
      } finally {
        busy = false;
      }
    }

    check();
    const timer = setInterval(check, EVERY_MS);
    document.addEventListener("visibilitychange", check);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [id, currency, notify]);
}
