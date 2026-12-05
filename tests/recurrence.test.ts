import { describe, expect, it } from "vitest";
import {
  findRecurrence,
  recurrenceLabel,
  shiftDate,
} from "../src/recurrence";
import {
  buildNextOccurrenceLine,
  rewriteFileContent,
  rewriteTaskLine,
} from "../src/writeback";
import { parseSettingsFrom, parseTaskLine } from "../src/parser";
import { DEFAULT_SETTINGS } from "../src/utils";

const settings = {
  markers: { ...DEFAULT_SETTINGS.markers },
  stamp: { ...DEFAULT_SETTINGS.stamp },
};
const now = new Date(2026, 11, 5, 18, 7);

describe("findRecurrence", () => {
  it("parses interval rules", () => {
    expect(findRecurrence("Water plants 🔁 every week")?.recurrence).toMatchObject({
      interval: 1,
      unit: "week",
      label: "every week",
    });
    expect(
      findRecurrence("Review 🔁 every 2 months 📅 2026-12-07")?.recurrence,
    ).toMatchObject({ interval: 2, unit: "month" });
  });

  it("parses weekday rules", () => {
    expect(findRecurrence("Standup 🔁 every monday")?.recurrence).toMatchObject({
      interval: 1,
      weekday: 1,
    });
  });

  it("parses Chinese rules", () => {
    expect(findRecurrence("浇水 🔁 每 2 周")?.recurrence).toMatchObject({
      interval: 2,
      unit: "week",
      label: "每 2 周",
    });
    expect(findRecurrence("写周报 🔁 每周")?.recurrence).toMatchObject({
      interval: 1,
      unit: "week",
    });
  });

  it("ignores text that does not look like a rule", () => {
    expect(findRecurrence("🔁 sometime soon")).toBeNull();
    expect(findRecurrence("no emoji every week")).toBeNull();
  });
});

describe("shiftDate", () => {
  const rule = (interval: number, unit: "day" | "week" | "month" | "year") =>
    findRecurrence(`🔁 every ${interval} ${unit}`)!.recurrence;

  it("shifts days, weeks, months and years", () => {
    expect(shiftDate("2026-12-07", rule(1, "day"))).toBe("2026-12-08");
    expect(shiftDate("2026-12-07", rule(2, "week"))).toBe("2026-12-21");
    expect(shiftDate("2026-12-07", rule(1, "month"))).toBe("2027-01-07");
    expect(shiftDate("2026-12-07", rule(1, "year"))).toBe("2027-12-07");
  });

  it("clamps to the end of shorter months", () => {
    expect(shiftDate("2026-01-31", rule(1, "month"))).toBe("2026-02-28");
    expect(shiftDate("2024-01-31", rule(1, "month"))).toBe("2024-02-29");
  });

  it("moves to the next matching weekday", () => {
    const monday = findRecurrence("🔁 every monday")!.recurrence;
    expect(shiftDate("2026-12-07", monday)).toBe("2026-12-14");
    expect(shiftDate("2026-12-08", monday)).toBe("2026-12-14");
  });

  it("rejects malformed dates", () => {
    expect(shiftDate("2026-13-01", rule(1, "day"))).toBeNull();
    expect(shiftDate("tomorrow", rule(1, "day"))).toBeNull();
  });
});

describe("recurrenceLabel", () => {
  it("prefers the text written by the user", () => {
    expect(recurrenceLabel(findRecurrence("🔁 every 3 days")!.recurrence)).toBe(
      "every 3 days",
    );
  });
});

describe("buildNextOccurrenceLine", () => {
  it("creates an unchecked copy with shifted plan dates", () => {
    const line =
      "- [ ] Water plants 🔁 every week 📅 2026-12-07 ✅ 2026-12-05 🕒 2026-12-05 18:07 ^plants";
    expect(buildNextOccurrenceLine(line, settings)).toBe(
      "- [ ] Water plants 🔁 every week 📅 2026-12-14",
    );
  });

  it("shifts labelled dates too", () => {
    const line = "- [ ] Review 🔁 every month due: 2026-01-31 scheduled: 2026-01-28";
    expect(buildNextOccurrenceLine(line, settings)).toBe(
      "- [ ] Review 🔁 every month due: 2026-02-28 scheduled: 2026-02-28",
    );
  });

  it("returns null when there is no rule", () => {
    expect(buildNextOccurrenceLine("- [ ] Plain task", settings)).toBeNull();
  });
});

describe("rewriteFileContent with recurring tasks", () => {
  const content = [
    "# Plan",
    "- [ ] Water plants 🔁 every week 📅 2026-12-07 ^plants",
    "  - [ ] Refill the can",
    "- [ ] Other task",
    "",
  ].join("\n");

  it("inserts the next occurrence after the task's subtree", () => {
    const next = rewriteFileContent(
      content,
      1,
      "- [ ] Water plants 🔁 every week 📅 2026-12-07 ^plants",
      "done",
      settings,
      now,
      { spawnNext: true },
    );
    expect(next?.split("\n")).toEqual([
      "# Plan",
      "- [x] Water plants 🔁 every week 📅 2026-12-07 🕒 2026-12-05 18:07 ^plants",
      "  - [ ] Refill the can",
      "- [ ] Water plants 🔁 every week 📅 2026-12-14",
      "- [ ] Other task",
      "",
    ]);
  });

  it("does not spawn when the option is off", () => {
    const next = rewriteFileContent(
      content,
      1,
      "- [ ] Water plants 🔁 every week 📅 2026-12-07 ^plants",
      "done",
      settings,
      now,
    );
    expect(next).not.toContain("2026-12-14");
  });

  it("does not duplicate an already inserted occurrence", () => {
    const once = rewriteFileContent(
      content,
      1,
      "- [ ] Water plants 🔁 every week 📅 2026-12-07 ^plants",
      "done",
      settings,
      now,
      { spawnNext: true },
    )!;
    // Re-running on the same (already completed) source must not add a copy.
    const again = rewriteFileContent(
      once,
      1,
      once.split("\n")[1],
      "done",
      settings,
      now,
      { spawnNext: true },
    )!;
    expect(again.split("\n").filter((line) => line.includes("2026-12-14"))).toHaveLength(1);
  });
});

describe("parser integration", () => {
  it("strips the rule from the title and keeps it on the task", () => {
    const parsed = parseTaskLine(
      "- [ ] Water plants 🔁 every week 📅 2026-12-07",
      parseSettingsFrom(DEFAULT_SETTINGS),
    );
    expect(parsed?.recurrence).toMatchObject({ interval: 1, unit: "week" });
    expect(parsed?.text).toBe("Water plants 📅 2026-12-07");
    expect(parsed?.dates.map((date) => date.value)).toEqual(["2026-12-07"]);
  });

  it("keeps the completion path unchanged", () => {
    expect(
      rewriteTaskLine("- [ ] Water 🔁 every week", "done", settings, now),
    ).toBe("- [x] Water 🔁 every week 🕒 2026-12-05 18:07");
  });
});
