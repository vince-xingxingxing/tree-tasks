import { describe, expect, it } from "vitest";
import {
  formatRelativeUpdateShort,
  isPathExcluded,
  isPathIncluded,
  isTaskUrgent,
} from "../src/utils";
import { parseContent, parseSettingsFrom } from "../src/parser";
import { DEFAULT_SETTINGS } from "../src/utils";

describe("folder scope", () => {
  it("treats an empty include list as the whole vault", () => {
    expect(isPathIncluded("Projects/A.md", [])).toBe(true);
  });

  it("matches included folders and their descendants only", () => {
    expect(isPathIncluded("Projects/A.md", ["Projects"])).toBe(true);
    expect(isPathIncluded("Projects/2026/A.md", ["Projects"])).toBe(true);
    expect(isPathIncluded("Other/A.md", ["Projects"])).toBe(false);
    expect(isPathIncluded("MyProjects/A.md", ["Projects"])).toBe(false);
  });

  it("normalises slashes in include entries", () => {
    expect(isPathIncluded("A/B.md", ["/A/"])).toBe(true);
    expect(isPathIncluded("A/B.md", ["A\\"])).toBe(true);
  });

  it("always skips the Obsidian config directory", () => {
    expect(isPathExcluded(".obsidian/plugins/x.md", [], ".obsidian")).toBe(true);
    expect(isPathExcluded(".trash/x.md", [".trash"], ".obsidian")).toBe(true);
    expect(isPathExcluded("Notes/x.md", [".trash"], ".obsidian")).toBe(false);
  });
});


describe("right-side update label", () => {
  it("drops the redundant 更新 suffix", () => {
    const now = new Date(2026, 11, 5, 12, 0).getTime();
    expect(formatRelativeUpdateShort(now - 3 * 86_400_000, now)).toBe("3 天前");
    expect(formatRelativeUpdateShort(now - 30_000, now)).toBe("刚刚");
  });
});


describe("urgent red text", () => {
  const now = new Date(2026, 11, 5, 12, 0).getTime();
  const settings = parseSettingsFrom(DEFAULT_SETTINGS);
  const task = (line: string) => parseContent("A.md", line, settings)[0];

  it("matches overdue and upcoming due dates within the window", () => {
    expect(isTaskUrgent(task("- [ ] t 📅 2026-12-07"), "due", 3, now)).toBe(true);
    expect(isTaskUrgent(task("- [ ] t 📅 2026-12-01"), "due", 3, now)).toBe(true);
    expect(isTaskUrgent(task("- [ ] t 📅 2026-12-09"), "due", 3, now)).toBe(false);
  });

  it("matches recent update stamps when configured", () => {
    const recent = task("- [ ] t 🕒 2026-12-04 10:00");
    const old = task("- [ ] t 🕒 2026-11-20 10:00");
    expect(isTaskUrgent(recent, "updated", 3, now)).toBe(true);
    expect(isTaskUrgent(old, "updated", 3, now)).toBe(false);
    expect(isTaskUrgent(recent, "due", 3, now)).toBe(false);
  });

  it("ignores finished tasks and disabled mode", () => {
    expect(isTaskUrgent(task("- [x] t 📅 2026-12-05"), "due", 3, now)).toBe(false);
    expect(isTaskUrgent(task("- [/] t 📅 2026-12-05"), "both", 3, now)).toBe(false);
    expect(isTaskUrgent(task("- [ ] t 📅 2026-12-05"), "off", 3, now)).toBe(false);
  });
});
