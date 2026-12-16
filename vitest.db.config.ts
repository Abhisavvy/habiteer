import { defineConfig } from "vitest/config";
import path from "node:path";

/**
 * The database suite: `npm run test:db`. It signs in, creates accounts and
 * moves coins, so it runs only against a test project. The setup file maps
 * TEST_SUPABASE_URL, TEST_SUPABASE_ANON_KEY and TEST_DATABASE_URL onto the
 * variables the suite reads, and refuses to start if they point at the
 * production project (review batch 6).
 */
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  test: {
    include: ["src/lib/db/**/*.test.ts"],
    setupFiles: ["src/lib/db/__tests__/setupTestTarget.ts"],
    environment: "node",
    testTimeout: 40000,
    fileParallelism: false,
  },
});
