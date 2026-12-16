import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../../../", import.meta.url).href);
const read = (f: string) => readFileSync(join(root, f), "utf8");

/** Every .ts/.tsx file under a folder, tests excluded. */
function sources(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) return name === "__tests__" ? [] : sources(rel);
    return /\.tsx?$/.test(name) ? [rel] : [];
  });
}

describe("navigation roots — Android Back never leaves the app from a deep screen", () => {
  it("puts the tabs under every stack screen", () => {
    expect(read("app/_layout.tsx")).toMatch(/export const unstable_settings = \{\s*initialRouteName: "\(tabs\)"/);
  });

  it("returns to Today by dismissing, never by pushing a second copy of the tabs", () => {
    const pushes = [...sources("app"), ...sources("src")].filter((f) => /router\.push\(\s*["']\/\(tabs\)["']\s*\)/.test(read(f)));
    expect(pushes).toEqual([]);
  });
});

describe("celebrations follow the pop-up rules", () => {
  it.each([
    "src/components/Modal.tsx",
    "src/features/completions/components/LevelUpOverlay.tsx",
    "src/features/rewards/components/RedeemSuccessOverlay.tsx",
  ])("%s dims the tab bar and closes on Back through usePopupRules", (f) => {
    expect(read(f)).toMatch(/usePopupRules\(/);
  });
});
