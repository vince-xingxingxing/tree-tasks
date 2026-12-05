import { describe, expect, it } from "vitest";
import {
  buildTaskLine,
  dueDates,
  findScheduleBlock,
  materialiseContent,
  parseRule,
  renderScheduleBlock,
  writeScheduleBlock,
  type ScheduleDefinition,
} from "../src/schedule";

const definition: ScheduleDefinition = {
  id: "s1",
  title: "浇花",
  rule: "every week",
  start: "2026-12-01",
  next: "2026-12-01",
  tags: ["生活"],
  people: ["张三"],
};

const note = `# 定时任务\n\n${renderScheduleBlock([definition])}\n`;

describe("parseRule", () => {
  it("accepts the documented rule strings", () => {
    expect(parseRule("every week")).toMatchObject({ interval: 1, unit: "week" });
    expect(parseRule("every 2 months")).toMatchObject({
      interval: 2,
      unit: "month",
    });
    expect(parseRule("every friday")).toMatchObject({ weekday: 5 });
  });

  it("rejects nonsense", () => {
    expect(parseRule("tomorrow")).toBeNull();
    expect(parseRule("")).toBeNull();
  });
});

describe("schedule block", () => {
  it("round-trips definitions through the note", () => {
    const block = findScheduleBlock(note);
    expect(block?.definitions).toHaveLength(1);
    expect(block?.definitions[0]).toMatchObject({
      id: "s1",
      title: "浇花",
      rule: "every week",
      next: "2026-12-01",
      tags: ["生活"],
      people: ["张三"],
    });
  });

  it("appends a block to a note without one", () => {
    const next = writeScheduleBlock("# Notes\n\n- [ ] something\n", [definition]);
    expect(next).toContain("```task-forest");
    expect(findScheduleBlock(next)?.definitions).toHaveLength(1);
    expect(next.startsWith("# Notes")).toBe(true);
  });

  it("replaces an existing block in place", () => {
    const changed = [{ ...definition, next: "2026-12-08" }];
    const next = writeScheduleBlock(note, changed);
    expect(next.match(/```task-forest/gu)).toHaveLength(1);
    expect(findScheduleBlock(next)?.definitions[0].next).toBe("2026-12-08");
  });

  it("survives broken yaml", () => {
    const broken = "# x\n\n```task-forest\n::: not yaml :::\n```\n";
    expect(findScheduleBlock(broken)?.definitions).toEqual([]);
  });

  it("drops definitions without a usable rule", () => {
    const broken = renderScheduleBlock([]).replace(
      "tasks: []",
      "tasks:\n  - id: a\n    title: x\n    rule: soon\n    next: 2026-12-01",
    );
    const content = `# x\n\n${broken}\n`;
    expect(findScheduleBlock(content)?.definitions).toEqual([]);
  });
});

describe("dueDates", () => {
  it("returns nothing while the next date is in the future", () => {
    expect(dueDates(definition, "2026-11-30")).toEqual({
      due: null,
      next: "2026-12-01",
    });
  });

  it("catches up to the first occurrence after today", () => {
    expect(dueDates(definition, "2026-12-10")).toEqual({
      due: "2026-12-01",
      next: "2026-12-15",
    });
  });
});

describe("buildTaskLine", () => {
  it("renders tags, people and the due date", () => {
    expect(buildTaskLine(definition, "2026-12-01")).toBe(
      "- [ ] 浇花 #生活 @张三 📅 2026-12-01",
    );
  });
});

describe("materialiseContent", () => {
  it("writes one task for the missed occurrence and advances next", () => {
    const result = materialiseContent(note, "2026-12-10");
    expect(result.generated).toEqual(["- [ ] 浇花 #生活 @张三 📅 2026-12-01"]);
    expect(result.content).toContain("- [ ] 浇花 #生活 @张三 📅 2026-12-01");
    expect(findScheduleBlock(result.content)?.definitions[0].next).toBe(
      "2026-12-15",
    );
  });

  it("is a no-op when nothing is due", () => {
    const result = materialiseContent(note, "2026-11-30");
    expect(result.content).toBe(note);
    expect(result.generated).toEqual([]);
  });

  it("does not duplicate an existing generated line", () => {
    const first = materialiseContent(note, "2026-12-10");
    const again = materialiseContent(first.content, "2026-12-10");
    expect(again.content).toBe(first.content);
    expect(again.generated).toEqual([]);
  });

  it("ignores notes without a block", () => {
    const result = materialiseContent("# plain\n", "2026-12-10");
    expect(result.content).toBe("# plain\n");
  });
});
