import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prevMonthWindow } from "@/features/widget/lifeWindow";

const root = fileURLToPath(new URL("../../../", import.meta.url).href);
const read = (f: string) => readFileSync(join(root, f), "utf8");
function sources(dir: string): string[] {
  return readdirSync(join(root, dir)).flatMap((name) => {
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) return name === "__tests__" ? [] : sources(rel);
    return /\.tsx?$/.test(name) ? [rel] : [];
  });
}

describe("review follow-ups — speed", () => {
  it("imports icons one by one, so the other ~3,500 stay out of the bundle", () => {
    const barrel = [...sources("app"), ...sources("src")].filter((f) => /from "lucide-react-native"/.test(read(f)));
    expect(barrel).toEqual([]);
  });

  it("draws All payments as a virtualised list, not every row at once", () => {
    const all = read("app/money/all.tsx");
    expect(all).toMatch(/<FlatList/);
    // The payment list itself (`shown`), not another object's `.shown`, such as the category chips.
    expect(all).not.toMatch(/(?<![.\w])shown\.map\(/);
  });

  it("loads the money widgets' data only when a money widget is on the home screen", () => {
    expect(read("app/(tabs)/_layout.tsx")).toMatch(/lifePlaced && <LifeWidgetSync \/>/);
  });
});

describe("prevMonthWindow — the widget refresh fetches last month only up to today's day", () => {
  it("stops last month at the same day number", () => {
    expect(prevMonthWindow("2026-12-16")).toEqual({ start: "2026-11-01", end: "2026-11-16" });
  });

  it("stops at the end of a shorter month", () => {
    expect(prevMonthWindow("2027-03-31")).toEqual({ start: "2027-02-01", end: "2027-02-28" });
  });
});
