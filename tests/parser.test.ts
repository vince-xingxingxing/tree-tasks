import { describe, expect, it } from "vitest";
import {
  normaliseMarkers,
  parseContent,
  parseSettingsFrom,
  parseTaskLine,
  resolveStatus,
  type ParseSettings,
} from "../src/parser";
import { DEFAULT_SETTINGS } from "../src/utils";

const settings: ParseSettings = parseSettingsFrom(DEFAULT_SETTINGS);

function parse(text: string, config: Partial<ParseSettings> = {}) {
  return parseContent("Notes/demo.md", text, { ...settings, ...config });
}

describe("task line parsing", () => {
  it("recognises todo, done, cancelled and in-progress markers", () => {
    const tasks = parse(
      [
        "- [ ] open",
        "- [x] done",
        "- [/] cancelled",
        "- [...] doing",
      ].join("\n"),
    );
    expect(tasks.map((task) => task.status)).toEqual([
      "todo",
      "done",
      "cancelled",
      "inProgress",
    ]);
  });

  it("accepts common aliases", () => {
    const markers = normaliseMarkers({});
    expect(resolveStatus("X", markers)).toBe("done");
    expect(resolveStatus("✓", markers)).toBe("done");
    expect(resolveStatus("-", markers)).toBe("cancelled");
    expect(resolveStatus(">", markers)).toBe("inProgress");
    expect(resolveStatus("?", markers)).toBeNull();
  });

  it("supports custom markers", () => {
    const custom = normaliseMarkers({
      done: "d",
      cancelled: "c",
      inProgress: "~",
    });
    const line = parseTaskLine("- [c] nope", {
      ...settings,
      markers: custom,
    });
    expect(line?.status).toBe("cancelled");
    expect(
      parseTaskLine("- [ ] still todo", { ...settings, markers: custom })?.status,
    ).toBe("todo");
  });

  it("preserves list marker, indentation and empty tasks", () => {
    const tasks = parse("    * [ ]\n1. [x] numbered");
    expect(tasks[0].marker).toBe("*");
    expect(tasks[0].indent).toBe(4);
    expect(tasks[0].text).toBe("");
    expect(tasks[0].status).toBe("todo");
    expect(tasks[1].marker).toBe("1.");
    expect(tasks[1].status).toBe("done");
  });

  it("does not treat unknown checkboxes as tasks", () => {
    expect(parse("- [?] mystery")).toHaveLength(0);
    expect(parse("- plain bullet")).toHaveLength(0);
  });
});

describe("metadata extraction", () => {
  it("extracts tags, people and dates", () => {
    const [task] = parse(
      "- [ ] Review launch plan #work/ops @alice 📅 2026-12-08 due:2026-12-08",
    );
    expect(task.tags).toEqual(["work/ops"]);
    expect(task.people).toEqual(["alice"]);
    expect(task.dates.map((date) => date.kind)).toEqual(["due", "due"]);
    expect(task.dueDate).toBe("2026-12-08");
  });

  it("extracts update stamps without leaking them into the title", () => {
    const [task] = parse(
      "- [ ] Ship it 🕒 2026-12-01 09:30 #release ^block-1",
    );
    expect(task.text).toBe("Ship it #release");
    expect(task.updatedAt).toBe(new Date(2026, 11, 1, 9, 30).getTime());
    expect(task.blockId).toBe("block-1");
    expect(task.tags).toEqual(["release"]);
  });

  it("renders wikilinks as people only when configured", () => {
    const content = "- [ ] Meet [[Alice Chen]] about [[Project X]]";
    const [normal] = parse(content);
    expect(normal.people).toEqual([]);
    const [asPeople] = parse(content, { wikilinksAsPeople: true });
    expect(asPeople.people).toContain("Alice Chen");
    expect(asPeople.people).toContain("Project X");
  });

  it("keeps chinese punctuation separated from mentions", () => {
    const [task] = parse("- [ ] 和 @张三，讨论 #设计。");
    expect(task.people).toEqual(["张三"]);
    expect(task.tags).toEqual(["设计"]);
  });
});

describe("document structure", () => {
  it("nests tasks by indentation inside their heading scope", () => {
    const tasks = parse(
      [
        "# Top",
        "- [ ] parent",
        "  - [ ] child",
        "    - [x] grandchild",
        "  - [ ] sibling child",
        "- [ ] second root",
        "## Sub",
        "- [ ] nested heading task",
      ].join("\n"),
    );
    const parent = tasks.find((task) => task.text === "parent");
    expect(parent?.children.map((task) => task.text)).toEqual([
      "child",
      "sibling child",
    ]);
    expect(parent?.children[0].children.map((task) => task.text)).toEqual([
      "grandchild",
    ]);
    expect(tasks.find((task) => task.text === "second root")?.parent).toBeNull();
    expect(tasks.find((task) => task.text === "nested heading task")?.headings)
      .toHaveLength(2);
  });

  it("ignores frontmatter, fenced code and comments", () => {
    const tasks = parse(
      [
        "---",
        "title: demo",
        "- [ ] not a task",
        "---",
        "```md",
        "- [ ] inside fence",
        "```",
        "> - [ ] quote",
        "- [ ] real",
      ].join("\n"),
    );
    expect(tasks.map((task) => task.text)).toEqual(["real"]);
  });

  it("resets nesting when a new heading starts", () => {
    const tasks = parse(
      [
        "# A",
        "- [ ] parent",
        "  - [ ] child",
        "# B",
        "  - [ ] indented but root in new heading",
      ].join("\n"),
    );
    const last = tasks[tasks.length - 1];
    expect(last.parent).toBeNull();
    expect(last.headings[0].text).toBe("B");
  });
});

describe("edge cases", () => {
  it("keeps a trailing hash in a heading title", () => {
    const tasks = parse("# C#\n- [ ] learn");
    expect(tasks[0].headings[0].text).toBe("C#");
  });

  it("parses update stamps with seconds", () => {
    const [task] = parse("- [ ] timed 🕒 2026-12-01 10:00:30");
    expect(task.text).toBe("timed");
    expect(task.updatedAt).toBe(new Date(2026, 11, 1, 10, 0, 30).getTime());
  });

  it("accepts emoji dates with a variation selector", () => {
    const [task] = parse("- [ ] Review \u{1F4C5}\uFE0F 2026-12-09");
    expect(task.dueDate).toBe("2026-12-09");
  });

  it("does not let a custom marker steal another status alias", () => {
    const markers = normaliseMarkers({ done: "/", inProgress: "x" });
    expect(markers.done).toBe("x");
    expect(markers.inProgress).toBe("...");
    expect(markers.cancelled).toBe("/");
  });
});
