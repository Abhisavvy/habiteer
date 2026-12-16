import "dotenv/config";
import { testTarget } from "../testTarget";

// Runs before every database test file: point the suite at the test project, or stop.
const t = testTarget(process.env);
process.env.EXPO_PUBLIC_SUPABASE_URL = t.url;
process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = t.anonKey;
process.env.DATABASE_URL = t.databaseUrl;
