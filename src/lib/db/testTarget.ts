/**
 * Where the database suite may run (review batch 6). Before, it ran against
 * production with the app's own keys. Returns the env to use, or throws: when a
 * test variable is missing, or when the test project is the production one.
 */
export function testTarget(env: Record<string, string | undefined>): { url: string; anonKey: string; databaseUrl: string } {
  const url = env.TEST_SUPABASE_URL;
  const anonKey = env.TEST_SUPABASE_ANON_KEY;
  const databaseUrl = env.TEST_DATABASE_URL;
  if (!url || !anonKey || !databaseUrl) {
    throw new Error("Set TEST_SUPABASE_URL, TEST_SUPABASE_ANON_KEY and TEST_DATABASE_URL for a test project (local Supabase or a second project).");
  }
  const prodHost = env.EXPO_PUBLIC_SUPABASE_URL ? new URL(env.EXPO_PUBLIC_SUPABASE_URL).host : null;
  const prodRef = prodHost?.split(".")[0] ?? null;
  if (prodHost && new URL(url).host === prodHost) throw new Error("TEST_SUPABASE_URL is the production project. Refusing to run.");
  if (prodRef && (databaseUrl.includes(prodRef) || (env.DATABASE_URL && databaseUrl === env.DATABASE_URL))) {
    throw new Error("TEST_DATABASE_URL is the production database. Refusing to run.");
  }
  return { url, anonKey, databaseUrl };
}
