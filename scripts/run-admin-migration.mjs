import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const legacyMigrationPath = path.join(
  rootDir,
  "docs",
  "legacy-migrations",
  "20261129000001_postdiao_owner_admin_reference.sql",
);

function main(args) {
  if (args.includes("--help")) {
    console.log(
      [
        "PostDiao legacy admin migration safety check",
        "",
        "This command never connects to PostgreSQL and never applies SQL.",
        "The historical owner/admin SQL is archived for reference because it is not",
        "part of the active v3.1 Supabase migration history.",
        "",
        "Usage:",
        "  bun run db:admin-setup       # reports NOT APPLIED",
        "  node scripts/run-admin-migration.mjs --dry-run",
      ].join("\n"),
    );
    return 0;
  }

  if (args.includes("--apply")) {
    console.error(
      "[PostDiao Admin Setup] NOT APPLIED: refusing to execute an archived legacy migration. " +
        "Review and port the required schema into a new, versioned Supabase migration first.",
    );
    return 1;
  }

  if (!args.includes("--dry-run")) {
    console.error(
      "[PostDiao Admin Setup] NOT APPLIED: no action requested. Use --dry-run to inspect the archived migration.",
    );
    return 1;
  }

  if (!fs.existsSync(legacyMigrationPath)) {
    console.error(
      "[PostDiao Admin Setup] NOT APPLIED: archived reference SQL was not found:",
      legacyMigrationPath,
    );
    return 1;
  }

  const sql = fs.readFileSync(legacyMigrationPath, "utf8");
  console.log("[PostDiao Admin Setup] NOT APPLIED (dry run only).");
  console.log("[PostDiao Admin Setup] Archived reference:", path.relative(rootDir, legacyMigrationPath));
  console.log("[PostDiao Admin Setup] SQL lines:", sql.split(/\r?\n/).length);
  console.log(
    "[PostDiao Admin Setup] No database URL was read, no PostgreSQL connection was opened, and no schema was changed.",
  );
  return 0;
}

process.exitCode = main(process.argv.slice(2));
