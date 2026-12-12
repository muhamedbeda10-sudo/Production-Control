import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const DB_TESTS = "tests/**/*Db.test.ts";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./", import.meta.url)),
    },
  },
  test: {
    environment: "node",
    // The tests on a real database (TRACKING_TEST_DATABASE_URL, docs/testing.md) share one database and empty its
    // tables first: their files run one at a time, beside everything else.
    projects: [
      { extends: true, test: { name: "unit", include: ["lib/**/*.test.ts", "tests/**/*.test.ts"], exclude: [DB_TESTS] } },
      { extends: true, test: { name: "db", include: [DB_TESTS], fileParallelism: false } },
    ],
  },
});
