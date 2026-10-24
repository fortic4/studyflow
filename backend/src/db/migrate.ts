import fs from "node:fs";
import path from "node:path";
import { query, closeDatabase, pingDatabase } from "./connection";

export const runMigrations = async (): Promise<void> => {
  console.log("[Migration] Checking MariaDB connection...");
  const isAlive = await pingDatabase();

  if (!isAlive) {
    console.warn("[Migration] MariaDB is currently unreachable. Ensure MariaDB is running locally.");
    return;
  }

  const migrationsDir = path.resolve(__dirname, "../../migrations");
  if (!fs.existsSync(migrationsDir)) {
    console.log("[Migration] No migrations folder found.");
    return;
  }

  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  console.log(`[Migration] Found ${files.length} migration file(s). Executing...`);

  for (const file of files) {
    const filePath = path.join(migrationsDir, file);
    const sql = fs.readFileSync(filePath, "utf-8");

    try {
      console.log(`[Migration] Applying ${file}...`);
      await query(sql);
      console.log(`[Migration] Successfully applied ${file}.`);
    } catch (error: unknown) {
      const err = error instanceof Error ? error.message : "Migration failed";
      console.error(`[Migration Error] Failed in ${file}: ${err}`);
      throw error;
    }
  }

  console.log("[Migration] All migrations completed successfully.");
};

if (require.main === module) {
  runMigrations()
    .catch((err) => {
      console.error("[Migration Fatal Error]", err);
      process.exit(1);
    })
    .finally(() => {
      closeDatabase();
    });
}
