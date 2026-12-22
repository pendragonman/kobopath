import "./lib/zodConfig.js";
import "dotenv/config";
import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth.js";
import accountRoutes from "./routes/accounts.js";
import transactionRoutes from "./routes/transactions.js";
import ruleRoutes from "./routes/rules.js";
import categoryRoutes from "./routes/categories.js";
import recurringRoutes from "./routes/recurring.js";
import aiRoutes from "./routes/ai.js";
import fxRoutes from "./routes/fx.js";
import { alertsRouter, inboundRouter } from "./routes/alerts.js";
import supportRoutes from "./routes/support.js";
import { notificationsRouter, cronRouter } from "./routes/notifications.js";
import importRoutes from "./routes/imports.js";
import budgetRoutes from "./routes/budgets.js";
import goalRoutes from "./routes/goals.js";
import debtRoutes from "./routes/debts.js";
import reportRoutes from "./routes/reports.js";

process.on("unhandledRejection", (err) => {
  console.error("Unhandled rejection:", err);
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
});

const app = express();
app.disable("x-powered-by");

// Behind Vercel's proxy, so req.ip must come from X-Forwarded-For; the auth
// rate limiters key off it.
app.set("trust proxy", 1);

// CLIENT_ORIGIN may be a comma-separated list, e.g.
// "https://my-app.vercel.app,http://localhost:5173"
const allowedOrigins = (process.env.CLIENT_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(cors({ origin: allowedOrigins }));

// The API only returns per-user data, so responses must never be cached or
// revalidated. Vercel's default `Cache-Control: public, max-age=0,
// must-revalidate` plus an ETag makes browsers revalidate, and the resulting
// 304 comes back without CORS headers, which browsers reject as a CORS error.
app.set("etag", false);
app.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  // Baseline hardening. Deliberately no Cross-Origin-Opener-Policy: it breaks
  // the Google Sign-In popup flow.
  res.set("X-Content-Type-Options", "nosniff");
  res.set("X-Frame-Options", "DENY");
  res.set("Referrer-Policy", "no-referrer");
  res.set("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  next();
});

// Inbound email (bank alerts) carries its own larger body limit, so it's
// mounted before the global JSON parser.
app.use("/api/inbound", inboundRouter);
app.use(express.json({ limit: "1mb" }));
app.use("/api/support", supportRoutes);

app.get("/api/health", (req, res) => res.json({ status: "ok" }));

app.use("/api/auth", authRoutes);
app.use("/api/accounts", accountRoutes);
app.use("/api/transactions", transactionRoutes);
app.use("/api/rules", ruleRoutes);
app.use("/api/categories", categoryRoutes);
app.use("/api/recurring", recurringRoutes);
app.use("/api/ai", aiRoutes);
app.use("/api/fx", fxRoutes);
app.use("/api/alerts", alertsRouter);
app.use("/api/import", importRoutes);
app.use("/api/budgets", budgetRoutes);
app.use("/api/goals", goalRoutes);
app.use("/api/debts", debtRoutes);
app.use("/api/reports", reportRoutes);
app.use("/api/notifications", notificationsRouter);
app.use("/api/cron", cronRouter);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
});

const port = process.env.PORT || 4000;

// Vercel (serverless) imports this module and uses the exported app.
// Locally, we start a normal listening server.
if (process.env.VERCEL !== "1") {
  app.listen(port, () => {
    console.log(`Server running on http://localhost:${port}`);
  });
}

export default app;
