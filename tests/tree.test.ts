import { describe, expect, it } from "vitest";
import type { FilterState, ParsedTask } from "../src/types";
import {
  buildFileTree,
  buildFolderTree,
  buildTree,
  filterBaseTasks,
  finishedAt,
} from "../src/tree";
import { parseContent, parseSettingsFrom } from "../src/parser";
import { DEFAULT_SETTINGS, emptyCounts } from "../src/utils";

const settings = parseSettingsFrom(DEFAULT_SETTINGS);
const now = new Date(2026, 11, 5, 18, 0).getTime();

function tasksFor(path: string, content: string): ParsedTask[] {
  return parseContent(path, content, settings);
}

function filter(overrides: Partial<FilterState> = {}): FilterState {
  return {
    statuses: ["todo", "inProgress", "done", "cancelled"],
    search: "",
    tag: null,
    person: null,
    filePath: null,
    hideArchived: false,
    archiveAfterDays: 7,
    hideUntimedArchived: false,
    now,
    ...overrides,
  };
}

describe("folder tree", () => {
  it("builds folder -> file -> heading -> task nodes", () => {
    const tasks = [
      ...tasksFor("Projects/Alpha.md", "# Plan\n- [ ] alpha task"),
      ...tasksFor("Projects/Sub/Beta.md", "- [ ] beta task"),
      ...tasksFor("Inbox.md", "- [ ] inbox task"),
    ];
    const nodes = buildFolderTree(tasks);
    const projects = nodes.find((node) => node.label === "Projects")!;
    expect(projects.kind).toBe("folder");
    expect(projects.counts.total).toBe(2);
    const alpha = projects.children.find(
      (node) => node.label === "Alpha / Plan",
    )!;
    expect(alpha.kind).toBe("file");
    expect(alpha.sublabel).toBe("Projects/Alpha.md");
    expect(alpha.children[0].task?.text).toBe("alpha task");

    const sub = projects.children.find(
      (node) => node.label === "Sub / Beta",
    )!;
    expect(sub.kind).toBe("folder");
    expect(sub.sublabel).toBe("Projects/Sub/Beta.md");
    expect(nodes.some((node) => node.label === "Inbox")).toBe(true);
  });

  it("keeps nested task hierarchies below the heading", () => {
    const tasks = tasksFor(
      "Work/Plan.md",
      "# Milestones\n- [ ] parent\n  - [ ] child\n  - [x] done child",
    );
    const nodes = buildFileTree("Work/Plan.md", tasks);
    const heading = nodes[0];
    const parent = heading.children[0];
    expect(parent.task?.text).toBe("parent");
    expect(parent.children).toHaveLength(2);
    expect(parent.counts.total).toBe(3);
    expect(parent.counts.done).toBe(1);
  });
});

describe("filtering", () => {
  it("searches text, tags, people and paths", () => {
    const tasks = [
      ...tasksFor("A.md", "- [ ] Write docs #docs @bob"),
      ...tasksFor("B.md", "- [ ] Fix bug #code @alice"),
    ];
    expect(filterBaseTasks(tasks, filter({ search: "docs" }))).toHaveLength(1);
    expect(filterBaseTasks(tasks, filter({ search: "@alice" }))).toHaveLength(1);
    expect(filterBaseTasks(tasks, filter({ search: "B.md" }))).toHaveLength(1);
    expect(filterBaseTasks(tasks, filter({ tag: "#code" }))).toHaveLength(1);
    expect(filterBaseTasks(tasks, filter({ person: "bob" }))).toHaveLength(1);
  });

  it("matches heading names in search", () => {
    const tasks = tasksFor("A.md", "# Roadmap / Q1\n- [ ] task");
    expect(
      filterBaseTasks(tasks, filter({ search: "Roadmap" })),
    ).toHaveLength(1);
  });

  it("hides finished tasks older than the retention window", () => {
    const oldDone = tasksFor("A.md", "- [x] old 🕒 2026-11-20 10:00")[0];
    const recentDone = tasksFor("A.md", "- [x] recent 🕒 2026-12-04 10:00")[0];
    const cancelledOld = tasksFor("B.md", "- [/] gone 🕒 2026-11-01")[0];
    const untimed = tasksFor("C.md", "- [x] no stamp")[0];
    const tasks = [oldDone, recentDone, cancelledOld, untimed];

    expect(
      filterBaseTasks(
        tasks,
        filter({ hideArchived: true, archiveAfterDays: 7 }),
      ).map((task) => task.text),
    ).toEqual(["recent", "no stamp"]);

    expect(
      filterBaseTasks(
        tasks,
        filter({
          hideArchived: true,
          archiveAfterDays: 7,
          hideUntimedArchived: true,
        }),
      ).map((task) => task.text),
    ).toEqual(["recent"]);
  });

  it("uses ✅ / ❌ dates as a completion fallback", () => {
    const done = tasksFor("A.md", "- [x] task ✅ 2026-11-01")[0];
    const cancelled = tasksFor("A.md", "- [/] task ❌ 2026-11-02")[0];
    expect(finishedAt(done)).toBe(new Date(2026, 10, 1).getTime());
    expect(finishedAt(cancelled)).toBe(new Date(2026, 10, 2).getTime());
    expect(
      filterBaseTasks(
        [done],
        filter({ hideArchived: true, archiveAfterDays: 7 }),
      ),
    ).toHaveLength(0);
  });

  it("applies the status pills after computing pill counts", () => {
    const tasks = [
      ...tasksFor("A.md", "- [ ] todo"),
      ...tasksFor("A.md", "- [x] done"),
      ...tasksFor("A.md", "- [...] doing"),
    ];
    const result = buildTree(tasks, "status", filter({ statuses: ["todo", "inProgress"] }));
    expect(result.baseCounts).toEqual({
      ...emptyCounts(),
      todo: 1,
      inProgress: 1,
      done: 1,
      total: 3,
    });
    expect(result.visibleTasks).toHaveLength(2);
    expect(result.nodes.map((node) => node.groupValue)).toEqual([
      "todo",
      "inProgress",
    ]);
  });
});

describe("grouping", () => {
  const tasks = [
    ...tasksFor("A.md", "- [ ] Shared #team @alice @bob\n- [ ] Solo #team @alice"),
    ...tasksFor("B.md", "- [ ] Untagged"),
  ];

  it("groups by person and duplicates multi-assignee tasks", () => {
    const { nodes } = buildTree(tasks, "person", filter());
    const alice = nodes.find((node) => node.label === "alice")!;
    const bob = nodes.find((node) => node.label === "bob")!;
    expect(alice.counts.total).toBe(2);
    expect(bob.counts.total).toBe(1);
    expect(nodes[nodes.length - 1].kind).toBe("unassigned");
  });

  it("groups by tag and exposes an untagged bucket", () => {
    const { nodes } = buildTree(tasks, "tag", filter());
    const team = nodes.find((node) => node.label === "team")!;
    expect(team.counts.total).toBe(2);
    expect(nodes.some((node) => node.label === "无标签")).toBe(true);
  });

  it("groups by file and keeps headings", () => {
    const { nodes } = buildTree(tasks, "file", filter());
    expect(nodes.map((node) => node.label)).toEqual(["A", "B"]);
    expect(nodes[0].sublabel).toBe("A.md");
  });
});

describe("flat group rendering", () => {
  it("does not duplicate subtasks inside a person group", () => {
    const tasks = tasksFor(
      "A.md",
      "- [ ] parent @alice\n  - [ ] child @alice",
    );
    const { nodes } = buildTree(tasks, "person", filter());
    const alice = nodes.find((node) => node.label === "alice")!;
    expect(alice.children.map((node) => node.task?.text)).toEqual([
      "parent @alice",
      "child @alice",
    ]);
    expect(alice.children[0].children).toHaveLength(0);
  });
});

describe("filtered hierarchy", () => {
  const tasks = tasksFor(
    "A.md",
    "- [ ] parent\n  - [x] done child\n  - [ ] todo child",
  );

  it("drops hidden children from a visible parent", () => {
    const { nodes } = buildTree(
      tasks,
      "file",
      filter({ statuses: ["todo", "inProgress"] }),
    );
    const parent = nodes[0].children[0];
    expect(parent.task?.text).toBe("parent");
    expect(parent.children.map((node) => node.task?.text)).toEqual([
      "todo child",
    ]);
    expect(parent.counts.total).toBe(2);
  });

  it("promotes a matching child when its parent is filtered out", () => {
    const { nodes } = buildTree(
      tasks,
      "file",
      filter({ statuses: ["todo", "inProgress"], search: "todo child" }),
    );
    expect(nodes[0].children.map((node) => node.task?.text)).toEqual([
      "todo child",
    ]);
  });

  it("does not include non-matching descendants when a parent matches", () => {
    const { nodes } = buildTree(
      tasks,
      "file",
      filter({ statuses: ["todo", "inProgress"], search: "parent" }),
    );
    const parent = nodes[0].children[0];
    expect(parent.task?.text).toBe("parent");
    expect(parent.children).toHaveLength(0);
  });
});

describe("tag hierarchy", () => {
  it("matches nested tags when filtering a parent tag", () => {
    const tasks = tasksFor(
      "A.md",
      "- [ ] one #project\n- [ ] two #project/alpha\n- [ ] three #other",
    );
    expect(filterBaseTasks(tasks, filter({ tag: "project" }))).toHaveLength(2);
    expect(
      filterBaseTasks(tasks, filter({ tag: "project/alpha" })),
    ).toHaveLength(1);
  });
});

describe("folder path compression", () => {
  it("joins a chain that only has data in the deepest folder", () => {
    const tasks = tasksFor("A/B/C/note.md", "- [ ] deep");
    const nodes = buildFolderTree(tasks);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].kind).toBe("folder");
    expect(nodes[0].label).toBe("A / B / C / note");
    expect(nodes[0].sublabel).toBe("A/B/C/note.md");
    expect(nodes[0].key).toBe("folder:A/B/C");
    expect(nodes[0].filePath).toBe("A/B/C/note.md");
    expect(nodes[0].counts.total).toBe(1);
    expect(nodes[0].children[0].task?.text).toBe("deep");
  });

  it("does not swallow a folder that owns files directly", () => {
    const tasks = [
      ...tasksFor("A/note.md", "- [ ] one"),
      ...tasksFor("A/B/note.md", "- [ ] two"),
    ];
    const nodes = buildFolderTree(tasks);
    const folder = nodes[0];
    expect(folder.label).toBe("A");
    expect(folder.children.map((node) => node.kind)).toEqual([
      "folder",
      "file",
    ]);
    expect(folder.children[0].label).toBe("B / note");
  });

  it("flattens an empty fork into full breadcrumb siblings", () => {
    const tasks = [
      ...tasksFor("A/B/note.md", "- [ ] one"),
      ...tasksFor("A/C/note.md", "- [ ] two"),
    ];
    const nodes = buildFolderTree(tasks);
    expect(nodes.map((node) => node.label)).toEqual([
      "A / B / note",
      "A / C / note",
    ]);
    expect(nodes.every((node) => node.kind === "folder")).toBe(true);
    expect(nodes.map((node) => node.children[0].task?.text)).toEqual([
      "one",
      "two",
    ]);
  });

  it("keeps a parent that has its own files while flattening empty children", () => {
    const tasks = [
      ...tasksFor("A/direct.md", "- [ ] direct"),
      ...tasksFor("A/B/C/deep.md", "- [ ] deep"),
    ];
    const nodes = buildFolderTree(tasks);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].label).toBe("A");
    const childFolders = nodes[0].children.filter(
      (node) => node.kind === "folder",
    );
    expect(childFolders[0].label).toBe("B / C / deep");
  });
});

describe("full path compression", () => {
  it("merges folder, file and heading chains into one breadcrumb", () => {
    const tasks = tasksFor(
      "工具收集/A/Plan.md",
      "# Milestone\n\n## Detail\n\n- [ ] one task",
    );
    const nodes = buildFolderTree(tasks);
    expect(nodes).toHaveLength(1);
    expect(nodes[0].label).toBe("工具收集 / A / Plan / Milestone / Detail");
    expect(nodes[0].filePath).toBe("工具收集/A/Plan.md");
    expect(nodes[0].children[0].task?.text).toBe("one task");
  });
});
