import { describe, expect, it } from "vitest";
import {
  appendStampToText,
  formatStamp,
  rewriteFileContent,
  rewriteTaskLine,
} from "../src/writeback";
import type { TaskForestSettings } from "../src/types";
import { DEFAULT_SETTINGS } from "../src/utils";

const now = new Date(2026, 11, 5, 18, 7);
const settings: TaskForestSettings = {
  ...DEFAULT_SETTINGS,
  markers: { ...DEFAULT_SETTINGS.markers },
  stamp: { ...DEFAULT_SETTINGS.stamp },
};

describe("formatStamp", () => {
  it("formats the supported tokens", () => {
    expect(formatStamp(now, "YYYY-MM-DD HH:mm")).toBe("2026-12-05 18:07");
    expect(formatStamp(now, "YYYY/MM/DD")).toBe("2026/12/05");
  });
});

describe("rewriteTaskLine", () => {
  it("marks a task done and appends the update time", () => {
    expect(rewriteTaskLine("- [ ] Buy milk", "done", settings, now)).toBe(
      "- [x] Buy milk 🕒 2026-12-05 18:07",
    );
  });

  it("uses the configured markers", () => {
    const custom = {
      ...settings,
      markers: { ...settings.markers, cancelled: "c", inProgress: "~" },
    };
    expect(rewriteTaskLine("- [ ] x", "cancelled", custom, now)).toContain(
      "- [c] x",
    );
    expect(rewriteTaskLine("- [ ] x", "inProgress", custom, now)).toContain(
      "- [~] x",
    );
  });

  it("replaces an existing stamp instead of stacking them", () => {
    const first = rewriteTaskLine("- [ ] Task", "done", settings, now)!;
    const later = new Date(2026, 11, 6, 8, 0);
    const second = rewriteTaskLine(first, "todo", settings, later)!;
    expect(second).toBe("- [ ] Task 🕒 2026-12-06 08:00");
    expect(second.match(/🕒/gu)).toHaveLength(1);
  });

  it("keeps a block id at the very end", () => {
    const line = rewriteTaskLine("- [ ] Task ^abc-123", "done", settings, now)!;
    expect(line).toBe("- [x] Task 🕒 2026-12-05 18:07 ^abc-123");
  });

  it("preserves indentation and the list marker", () => {
    expect(
      rewriteTaskLine("    2. [ ] Nested", "inProgress", settings, now),
    ).toBe("    2. [...] Nested 🕒 2026-12-05 18:07");
  });

  it("leaves the line alone when timestamps are disabled", () => {
    const withoutStamp = {
      ...settings,
      stamp: { ...settings.stamp, enabled: false },
    };
    expect(rewriteTaskLine("- [ ] x", "done", withoutStamp, now)).toBe(
      "- [x] x",
    );
  });

  it("returns null for non-task lines", () => {
    expect(rewriteTaskLine("plain text", "done", settings, now)).toBeNull();
  });
});

describe("rewriteFileContent", () => {
  it("updates only the requested line", () => {
    const content = ["# Title", "", "- [ ] first", "- [ ] second"].join("\n");
    const next = rewriteFileContent(content, 2, "- [ ] first", "done", settings, now);
    expect(next).toBe(
      ["# Title", "", "- [x] first 🕒 2026-12-05 18:07", "- [ ] second"].join(
        "\n",
      ),
    );
  });

  it("keeps CRLF newlines", () => {
    const content = "- [ ] a\r\n- [ ] b\r\n";
    const next = rewriteFileContent(content, 0, "- [ ] a", "done", settings, now)!;
    expect(next).toContain("\r\n");
    expect(next.startsWith("- [x] a 🕒 2026-12-05 18:07\r\n")).toBe(true);
  });

  it("refuses to write when the file changed underneath", () => {
    expect(
      rewriteFileContent("- [ ] something else", 0, "- [ ] stale", "done", settings, now),
    ).toBeNull();
  });
});

describe("appendStampToText", () => {
  it("replaces an old stamp", () => {
    expect(
      appendStampToText("Task 🕒 2026-12-01 10:00", settings, now),
    ).toBe("Task 🕒 2026-12-05 18:07");
  });
});
