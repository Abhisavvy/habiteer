import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildConstantsSql } from "./sqlConstants";

/**
 * Mirrors src/features/gamification/constants.ts into SQL (see sqlConstants.ts).
 * Run `npm run db:gen-sql` whenever constants.ts changes; a unit test fails
 * until the committed file matches.
 */
const outPath = join(__dirname, "..", "src", "lib", "db", "generated", "constants.sql");
writeFileSync(outPath, buildConstantsSql());
console.log("Wrote", outPath);
