import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Money code must count days in India time. The UTC `today()` belongs to habits only. */
const MONEY_FILES = [
  "app/(tabs)/money.tsx", "app/money/add.tsx", "app/money/all.tsx", "app/money/earn.tsx", "app/money/spend.tsx",
  "app/money/sort.tsx", "app/money/[id].tsx", "app/goals/budget.tsx", "app/goals/saving.tsx",
  "src/features/widget/lifeData.ts", "src/features/money/ui/components/SortCard.tsx",
];
const root = fileURLToPath(new URL("../../../../../", import.meta.url).href);
const UTC_TODAY = /import\s*\{[^}]*\btoday\b[^}]*\}\s*from\s*"@\/features\/trackables\/today"/;

describe("money screens and the money widget use India's day", () => {
  it.each(MONEY_FILES)("%s does not import the UTC today()", (f) => {
    expect(readFileSync(root + f, "utf8")).not.toMatch(UTC_TODAY);
  });
});
