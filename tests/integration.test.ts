// @ts-nocheck
import { beforeEach, describe, expect, it } from "vitest";
import TaskForestPlugin from "../src/main";
import { VIEW_TYPE } from "../src/constants";
import { TaskForestView } from "../src/view";
import { MarkdownView, contentOf, createApp, resetNotices } from "./mocks/obsidian";

const manifest = {
  id: "task-forest",
  name: "Task Forest",
  version: "1.0.0",
  minAppVersion: "1.5.0",
};

const FILES = {
  "Inbox.md": `# Inbox

- [ ] alpha task #work @alice 📅 2026-12-10
- [x] done task
`,
  "Projects/Plan.md": `- [...] beta project
  - [ ] child step
`,
  ".trash/Old.md": `- [ ] archived task
`,
};

function flush() {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function settle() {
  await flush();
  await flush();
  await flush();
}

function rows(view) {
  return [...view.contentEl.querySelectorAll(".tf-task-row")];
}

describe("plugin integration", () => {
  let app;
  let plugin;
  let view;

  beforeEach(async () => {
    resetNotices();
    app = createApp(FILES);
    plugin = new TaskForestPlugin(app, manifest);
    await plugin.onload();
    await settle();
    await plugin.rescan();
    await settle();
    const leaves = app.workspace.getLeavesOfType(VIEW_TYPE);
    expect(leaves).toHaveLength(1);
    view = leaves[0].view;
    expect(view).toBeInstanceOf(TaskForestView);
    expect(leaves[0].pinned).toBe(true);
  });

  it("opens the task tree on startup and renders collected tasks", () => {
    expect(rows(view)).toHaveLength(4);
    expect(view.contentEl.textContent).toContain("alpha task");
    expect(view.contentEl.textContent).toContain("beta project");
    expect(view.contentEl.textContent).not.toContain("archived task");
    expect(view.contentEl.querySelector(".tf-heading")?.textContent).toBe(
      "任务树",
    );
  });

  it("cycles todo → inProgress → done → cancelled → todo from the checkbox", async () => {
    const clickCheck = () => {
      const row = rows(view).find((entry) =>
        entry.textContent?.includes("alpha task"),
      );
      expect(row).toBeTruthy();
      row.querySelector(".tf-check").dispatchEvent(
        new MouseEvent("click", { bubbles: true }),
      );
    };

    for (const marker of ["...", "x", "/", " "]) {
      clickCheck();
      await settle();
      await settle();
      const line = contentOf(app, "Inbox.md")
        .split("\n")
        .find((entry) => entry.includes("alpha task"));
      expect(line).toContain(`- [${marker}] alpha task`);
    }

    const content = contentOf(app, "Inbox.md");
    expect(content.match(/🕒/gu)).toHaveLength(1);
    expect(rows(view)).toHaveLength(4);
    const finalRow = rows(view).find((entry) =>
      entry.textContent?.includes("alpha task"),
    );
    expect(finalRow.querySelector(".tf-task-side")).toBeTruthy();
    expect(finalRow.querySelector(".tf-task-meta")).toBeNull();
    expect(finalRow.querySelector(".tf-state")).toBeNull();
  });

  it("filters by search and promotes a matching subtask", async () => {
    const input = view.contentEl.querySelector(".tf-search-input");
    input.value = "beta";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    await settle();
    expect(rows(view)).toHaveLength(1);
    expect(rows(view)[0].textContent).toContain("beta project");

    input.value = "child";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 200));
    await settle();
    expect(rows(view)).toHaveLength(1);
    expect(rows(view)[0].textContent).toContain("child step");
  });

  it("toggles status filters and restores all", async () => {
    view.contentEl.querySelector(".tf-pill--done").click();
    await settle();
    expect(rows(view)).toHaveLength(3);

    view.contentEl.querySelector(".tf-pill--all").click();
    await settle();
    expect(rows(view)).toHaveLength(4);
  });

  it("opens the management panel", async () => {
    const button = view.contentEl.querySelector(
      '[aria-label="扫描与归档管理"]',
    );
    button.click();
    await settle();
    const panel = view.contentEl.querySelector(".tf-manage.is-open");
    expect(panel).toBeTruthy();
    expect(panel.textContent).toContain("仅包含");
    expect(panel.textContent).toContain("排除（优先）");
    expect(panel.textContent).toContain(".trash");
  });

  it("applies the configured task line height to the view", async () => {
    expect(view.contentEl.style.getPropertyValue("--tf-task-line-height")).toBe(
      "1.55",
    );
    await plugin.updateSettings({ lineHeight: 1.9 });
    await settle();
    expect(view.contentEl.style.getPropertyValue("--tf-task-line-height")).toBe(
      "1.9",
    );
  });

  it("applies the folder path shade color and off switch", async () => {
    expect(
      view.contentEl.style.getPropertyValue("--tf-folder-path-bg"),
    ).toBe("#e8f2ff");
    expect(view.contentEl.querySelector(".tf-folder-path-row")).toBeTruthy();

    await plugin.updateSettings({ folderPathColor: "#ffeedd" });
    await settle();
    expect(
      view.contentEl.style.getPropertyValue("--tf-folder-path-bg"),
    ).toBe("#ffeedd");

    await plugin.updateSettings({ folderPathShade: false });
    await settle();
    expect(view.contentEl.classList.contains("tf-folder-shade-off")).toBe(true);
  });

  it("renders the settings tab", () => {
    const tab = plugin.settingTab;
    expect(tab).toBeTruthy();
    tab.display();
    expect(tab.containerEl.textContent).toContain("任务树 Task Forest");
    expect(tab.containerEl.textContent).toContain("启动与首页");
    expect(tab.containerEl.textContent).toContain("扫描范围");
    expect(tab.containerEl.textContent).toContain("仅包含这些文件夹");
    expect(tab.containerEl.textContent).toContain(".trash");
  });

  it("scopes to the last note when the task view is active", async () => {
    const row = rows(view).find((entry) =>
      entry.textContent?.includes("alpha task"),
    );
    row.querySelector(".tf-task-title").click();
    await settle();
    expect(app.workspace.activeLeaf.file.path).toBe("Inbox.md");
    app.workspace.activeLeaf = app.workspace.getLeavesOfType(VIEW_TYPE)[0];

    view.contentEl
      .querySelector('[aria-label="仅显示当前笔记中的任务"]')
      .click();
    await settle();
    expect(rows(view)).toHaveLength(2);
  });

  it("renders a deep folder chain as one slash-joined path", async () => {
    const deepApp = createApp({
      "A/B/C/note.md": "- [ ] deep task\n",
    });
    const deepPlugin = new TaskForestPlugin(deepApp, manifest);
    await deepPlugin.onload();
    await settle();
    await deepPlugin.rescan();
    await settle();
    const deepView = deepApp.workspace.getLeavesOfType(VIEW_TYPE)[0].view;
    const title = deepView.contentEl.querySelector(
      ".tf-node--folder > .tf-group-row .tf-node-title",
    );
    expect(title.textContent).toBe("A/B/C/note");
    expect(title.querySelectorAll(".tf-path-sep")).toHaveLength(3);
    expect(deepView.contentEl.textContent).toContain("deep task");
  });

  it("scans only included folders and lets exclusions win", async () => {
    const scopedApp = createApp({
      "Include/A.md": "- [ ] included scope\n",
      "Include/Skip/B.md": "- [ ] skipped scope\n",
      "Other/C.md": "- [ ] other scope\n",
    });
    const scopedPlugin = new TaskForestPlugin(scopedApp, manifest);
    await scopedPlugin.onload();
    await settle();
    await scopedPlugin.updateSettings({
      includedFolders: ["Include"],
      excludedFolders: ["Include/Skip"],
    });
    await scopedPlugin.rescan();
    await settle();
    const scopedView =
      scopedApp.workspace.getLeavesOfType(VIEW_TYPE)[0].view;
    expect(scopedView.contentEl.textContent).toContain("included scope");
    expect(scopedView.contentEl.textContent).not.toContain("skipped scope");
    expect(scopedView.contentEl.textContent).not.toContain("other scope");
  });

  it("opens the source note at the task line", async () => {
    const row = rows(view).find((entry) =>
      entry.textContent?.includes("alpha task"),
    );
    row.querySelector(".tf-task-title").click();
    await settle();
    const leaf = app.workspace.activeLeaf;
    expect(leaf.view).toBeInstanceOf(MarkdownView);
    expect(leaf.view.editor.cursor.line).toBe(2);
  });
});
