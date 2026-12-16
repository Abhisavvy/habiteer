/**
 * Deploys the Edge Functions.
 *
 *   npm run edge:deploy            both functions
 *   npm run edge:deploy -- ingest  only the bank-alert forwarder endpoint
 *   npm run edge:deploy -- recipe  only the recipe endpoint
 *
 * 1. Rebuilds both bundles in supabase/functions/_shared from src/.
 * 2. Reads the project ref from EXPO_PUBLIC_SUPABASE_URL in .env, so the ref is
 *    never written into the public repo.
 * 3. Deploys. `ingest` runs with --no-verify-jwt: forwarders have no user
 *    session, and the x-ingest-token header is the credential. `recipe` keeps
 *    JWT verification on: only signed-in app users may call it.
 * Needs `npx supabase login` once on this machine.
 */
import "dotenv/config";
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { BUNDLES, bundle } from "./sync-edge-shared";

const FUNCTIONS: Record<string, string[]> = {
  ingest: ["--no-verify-jwt"],
  recipe: [],
};

async function main() {
  const only = process.argv[2];
  if (only && !FUNCTIONS[only]) throw new Error(`Unknown function "${only}". Use ingest or recipe.`);

  for (const b of BUNDLES) {
    writeFileSync(b.outfile, await bundle(b));
    console.log(`Rebuilt ${b.outfile}`);
  }

  const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const ref = url ? new URL(url).hostname.split(".")[0] : "";
  if (!/^[a-z0-9]{20}$/.test(ref)) throw new Error("Could not read the project ref from EXPO_PUBLIC_SUPABASE_URL in .env.");

  for (const name of only ? [only] : Object.keys(FUNCTIONS)) {
    // --use-api bundles on Supabase's side, so Docker is not needed.
    // --yes: running this script is the confirmation; the CLI refuses to prompt without a terminal.
    // --remote replaced the deprecated --project-ref.
    execFileSync(
      "npx",
      ["supabase", "functions", "deploy", name, `--remote=${ref}`, ...FUNCTIONS[name], "--use-api", "--yes"],
      { stdio: "inherit", cwd: join(__dirname, "..") },
    );
    console.log(`Deployed ${name}: https://${ref}.supabase.co/functions/v1/${name}`);
  }
}

main().catch((err) => {
  console.error("FAILED:", err.message);
  process.exit(1);
});
