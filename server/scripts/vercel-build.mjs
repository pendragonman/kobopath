// Vercel runs this (npm run vercel-build) when it builds the API.
//
// On production deploys it applies schema.prisma to the database with
// `prisma db push`, so new tables (like Category) exist before the new code
// serves traffic. `db push` refuses any change that would lose data, so it
// can only add. Preview deploys skip it so unmerged branches never touch the
// production database.
//
// If the push fails (for example DIRECT_URL isn't set in Vercel), the build
// still succeeds: the app falls back to safe defaults until the schema is
// applied, rather than the whole API failing to deploy.
import { execSync } from "node:child_process";

const run = (command) => execSync(command, { stdio: "inherit" });

run("npx prisma generate");

if (process.env.VERCEL_ENV === "production") {
  try {
    run("npx prisma db push --skip-generate");
    console.log("[vercel-build] Database schema is up to date.");
  } catch {
    console.warn(
      "[vercel-build] Could not apply the database schema. The API will run with fallbacks. " +
        "Check that DATABASE_URL and DIRECT_URL are set for Production, then redeploy."
    );
  }
} else {
  console.log(`[vercel-build] Skipping schema push for ${process.env.VERCEL_ENV || "local"} build.`);
}
