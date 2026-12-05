import {
  Editor,
  MarkdownView,
  Notice,
  Plugin,
  TFile,
  WorkspaceLeaf,
} from "obsidian";
import { VIEW_TYPE } from "./constants";
import { TaskForestView } from "./view";
import { TaskForestSettingTab } from "./settings";
import { TaskScanner } from "./scanner";
import { normaliseMarkers, parseSettingsFrom, parseTaskLine } from "./parser";
import {
  buildNextOccurrenceLine,
  rewriteFileContent,
  rewriteTaskLine,
} from "./writeback";
import type { TaskForestSettings, TaskStatus } from "./types";
import {
  findScheduleBlock,
  materialiseContent,
  renderScheduleBlock,
  writeScheduleBlock,
  type ScheduleDefinition,
} from "./schedule";
import { ScheduleModal } from "./ui/schedule-modal";
import {
  DEFAULT_SETTINGS,
  STATUS_LABELS,
  STAMP_FORMATS,
  STATUS_ORDER,
  isoToday,
  normaliseFolder,
} from "./utils";

function mergeSettings(raw: unknown): TaskForestSettings {
  const data =
    raw && typeof raw === "object"
      ? (raw as Partial<TaskForestSettings>)
      : {};
  const rawStamp =
    data.stamp && typeof data.stamp === "object" ? data.stamp : {};
  const stamp = { ...DEFAULT_SETTINGS.stamp, ...rawStamp };
  if (typeof stamp.prefix !== "string" || stamp.prefix.trim().length === 0) {
    stamp.prefix = DEFAULT_SETTINGS.stamp.prefix;
  }
  if (
    typeof stamp.format !== "string" ||
    !(STAMP_FORMATS as readonly string[]).includes(stamp.format)
  ) {
    stamp.format = DEFAULT_SETTINGS.stamp.format;
  }
  stamp.enabled =
    typeof stamp.enabled === "boolean"
      ? stamp.enabled
      : DEFAULT_SETTINGS.stamp.enabled;
  stamp.showInView =
    typeof stamp.showInView === "boolean"
      ? stamp.showInView
      : DEFAULT_SETTINGS.stamp.showInView;
  const folderList = (
    value: unknown,
    fallback: string[],
  ): string[] => {
    if (!Array.isArray(value)) return [...fallback];
    return [
      ...new Set(
        value
          .filter((entry): entry is string => typeof entry === "string")
          .map(normaliseFolder)
          .filter(Boolean),
      ),
    ];
  };
  const excluded = folderList(
    data.excludedFolders,
    DEFAULT_SETTINGS.excludedFolders,
  );
  const included = folderList(data.includedFolders, []);
  const days = Number(data.archiveAfterDays);
  const rawLineHeight = Number(data.lineHeight);
  const lineHeight = Number.isFinite(rawLineHeight)
    ? Math.min(2, Math.max(0.8, rawLineHeight))
    : DEFAULT_SETTINGS.lineHeight;
  const urgentMode =
    data.urgentMode === "off" ||
    data.urgentMode === "due" ||
    data.urgentMode === "updated" ||
    data.urgentMode === "both"
      ? data.urgentMode
      : DEFAULT_SETTINGS.urgentMode;
  const rawUrgentDays = Number(data.urgentDays);
  const urgentDays = Number.isFinite(rawUrgentDays)
    ? Math.min(30, Math.max(1, Math.round(rawUrgentDays)))
    : DEFAULT_SETTINGS.urgentDays;
  const folderPathColor =
    typeof data.folderPathColor === "string" &&
    /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu.test(data.folderPathColor)
      ? data.folderPathColor
      : DEFAULT_SETTINGS.folderPathColor;
  const folderPathShade =
    typeof data.folderPathShade === "boolean"
      ? data.folderPathShade
      : DEFAULT_SETTINGS.folderPathShade;
  const scheduleFile =
    typeof data.scheduleFile === "string"
      ? normaliseFolder(data.scheduleFile.trim())
      : DEFAULT_SETTINGS.scheduleFile;
  const groupBy =
    data.defaultGroupBy === "file" ||
    data.defaultGroupBy === "person" ||
    data.defaultGroupBy === "tag" ||
    data.defaultGroupBy === "status" ||
    data.defaultGroupBy === "folder"
      ? data.defaultGroupBy
      : DEFAULT_SETTINGS.defaultGroupBy;
  return {
    ...DEFAULT_SETTINGS,
    ...data,
    markers: normaliseMarkers(data.markers),
    stamp,
    defaultGroupBy: groupBy,
    excludedFolders: excluded,
    includedFolders: included,
    archiveAfterDays:
      Number.isFinite(days) && days > 0
        ? Math.min(3650, Math.round(days))
        : DEFAULT_SETTINGS.archiveAfterDays,
    openOnStartup:
      typeof data.openOnStartup === "boolean"
        ? data.openOnStartup
        : DEFAULT_SETTINGS.openOnStartup,
    pinTab:
      typeof data.pinTab === "boolean" ? data.pinTab : DEFAULT_SETTINGS.pinTab,
    hideArchived:
      typeof data.hideArchived === "boolean"
        ? data.hideArchived
        : DEFAULT_SETTINGS.hideArchived,
    hideUntimedArchived:
      typeof data.hideUntimedArchived === "boolean"
        ? data.hideUntimedArchived
        : DEFAULT_SETTINGS.hideUntimedArchived,
    wikilinksAsPeople:
      typeof data.wikilinksAsPeople === "boolean"
        ? data.wikilinksAsPeople
        : DEFAULT_SETTINGS.wikilinksAsPeople,
    onlyCurrentFileByDefault:
      typeof data.onlyCurrentFileByDefault === "boolean"
        ? data.onlyCurrentFileByDefault
        : DEFAULT_SETTINGS.onlyCurrentFileByDefault,
    showCompletedByDefault:
      typeof data.showCompletedByDefault === "boolean"
        ? data.showCompletedByDefault
        : DEFAULT_SETTINGS.showCompletedByDefault,
    showCancelledByDefault:
      typeof data.showCancelledByDefault === "boolean"
        ? data.showCancelledByDefault
        : DEFAULT_SETTINGS.showCancelledByDefault,
    lineHeight,
    urgentMode,
    urgentDays,
    folderPathShade,
    folderPathColor,
    scheduleFile,
  };
}

export default class TaskForestPlugin extends Plugin {
  declare settings: TaskForestSettings;
  scanner!: TaskScanner;
  private rescanTimer: number | null = null;
  private materialising = false;
  private lastMaterialiseAt = 0;

  async onload(): Promise<void> {
    await this.loadSettings();

    this.registerView(VIEW_TYPE, (leaf) => new TaskForestView(leaf, this));

    this.scanner = new TaskScanner(
      this.app,
      () => this.settings,
      () => this.notifyViews(),
    );
    this.scanner.start();

    this.addRibbonIcon("list-tree", "打开任务树", () => {
      void this.activateView();
    });

    this.registerCommands();
    this.registerEditorMenu();
    this.addSettingTab(new TaskForestSettingTab(this.app, this));

    this.app.workspace.onLayoutReady(() => {
      if (this.settings.openOnStartup) {
        void this.activateView();
      }
      void this.materialiseSchedules(true);
    });
  }

  onunload(): void {
    if (this.rescanTimer !== null) window.clearTimeout(this.rescanTimer);
    this.scanner?.stop();
  }

  private registerCommands(): void {
    this.addCommand({
      id: "open-task-tree",
      name: "打开任务树",
      callback: () => {
        void this.activateView();
      },
    });

    this.addCommand({
      id: "open-task-tree-home",
      name: "打开任务树并固定为首页标签",
      callback: () => {
        void this.openHome();
      },
    });

    this.addCommand({
      id: "manage-schedules",
      name: "管理定时任务",
      callback: () => {
        this.openScheduleManager();
      },
    });

    this.addCommand({
      id: "rescan",
      name: "重新扫描任务",
      callback: () => {
        void this.rescan();
      },
    });

    this.addCommand({
      id: "mark-done",
      name: "当前任务：标记为完成",
      editorCheckCallback: (checking, editor) =>
        this.withCurrentTask(editor, checking, (line, status) => {
          void this.applyStatusAtLine(editor, line, status, "done");
        }),
    });

    this.addCommand({
      id: "mark-in-progress",
      name: "当前任务：标记为进行中",
      editorCheckCallback: (checking, editor) =>
        this.withCurrentTask(editor, checking, (line, status) => {
          void this.applyStatusAtLine(editor, line, status, "inProgress");
        }),
    });

    this.addCommand({
      id: "mark-cancelled",
      name: "当前任务：标记为取消",
      editorCheckCallback: (checking, editor) =>
        this.withCurrentTask(editor, checking, (line, status) => {
          void this.applyStatusAtLine(editor, line, status, "cancelled");
        }),
    });

    this.addCommand({
      id: "mark-todo",
      name: "当前任务：重置为待办",
      editorCheckCallback: (checking, editor) =>
        this.withCurrentTask(editor, checking, (line, status) => {
          void this.applyStatusAtLine(editor, line, status, "todo");
        }),
    });

    this.addCommand({
      id: "toggle-done",
      name: "当前任务：切换完成状态",
      editorCheckCallback: (checking, editor) =>
        this.withCurrentTask(editor, checking, (line, status) => {
          const next: TaskStatus = status === "done" ? "todo" : "done";
          void this.applyStatusAtLine(editor, line, status, next);
        }),
    });

    this.addCommand({
      id: "cycle-status",
      name: "当前任务：循环切换状态",
      editorCheckCallback: (checking, editor) =>
        this.withCurrentTask(editor, checking, (line, status) => {
          const index = STATUS_ORDER.indexOf(status);
          const next = STATUS_ORDER[(index + 1) % STATUS_ORDER.length];
          void this.applyStatusAtLine(editor, line, status, next);
        }),
    });
  }

  private withCurrentTask(
    editor: Editor,
    checking: boolean,
    action: (line: number, status: TaskStatus) => void,
  ): boolean {
    const line = editor.getCursor().line;
    const parsed = parseTaskLine(
      editor.getLine(line),
      parseSettingsFrom(this.settings),
    );
    if (!parsed) return false;
    if (!checking) action(line, parsed.status);
    return true;
  }

  private registerEditorMenu(): void {
    this.registerEvent(
      this.app.workspace.on("editor-menu", (menu, editor) => {
        const line = editor.getCursor().line;
        const raw = editor.getLine(line);
        const parsed = parseTaskLine(raw, parseSettingsFrom(this.settings));
        if (!parsed) return;
        menu.addSeparator();
        for (const status of ["done", "inProgress", "cancelled", "todo"] as TaskStatus[]) {
          menu.addItem((item) =>
            item
              .setTitle(`任务树：标记为${STATUS_LABELS[status]}`)
              .setIcon(status === "done" ? "check" : status === "cancelled" ? "x" : "circle-dot")
              .onClick(() => {
                void this.applyStatusAtLine(editor, line, parsed.status, status);
              }),
          );
        }
      }),
    );
  }

  private async applyStatusAtLine(
    editor: Editor,
    line: number,
    current: TaskStatus,
    next: TaskStatus,
  ): Promise<void> {
    if (current === next) return;
    const raw = editor.getLine(line);
    const rewritten = rewriteTaskLine(raw, next, {
      markers: this.settings.markers,
      stamp: this.settings.stamp,
    });
    if (rewritten === null) return;
    editor.setLine(line, rewritten);
    editor.setCursor({ line, ch: 0 });
    new Notice(`已标记为${STATUS_LABELS[next]}`);
  }

  private async openHome(): Promise<void> {
    await this.updateSettings({ openOnStartup: true, pinTab: true });
    await this.activateView(true);
  }

  async activateView(forcePin = false): Promise<void> {
    const { workspace } = this.app;
    let leaf: WorkspaceLeaf | undefined =
      workspace.getLeavesOfType(VIEW_TYPE)[0];
    if (!leaf) {
      leaf = workspace.getLeaf("tab");
      await leaf.setViewState({ type: VIEW_TYPE, active: true });
    }
    if (this.settings.pinTab || forcePin) {
      try {
        leaf.setPinned(true);
      } catch {
        // Older Obsidian versions may not support pinning; the view still opens.
      }
    }
    await workspace.revealLeaf(leaf);
  }

  notifyViews(): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      if (leaf.view instanceof TaskForestView) leaf.view.scheduleRefresh();
    }
  }

  setPinnedAll(pinned: boolean): void {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE)) {
      try {
        leaf.setPinned(pinned);
      } catch {
        // Older versions may not support pinning; opening the view still works.
      }
    }
  }

  async updateSettings(patch: Partial<TaskForestSettings>): Promise<void> {
    this.settings = {
      ...this.settings,
      ...patch,
      markers: { ...this.settings.markers, ...(patch.markers ?? {}) },
      stamp: { ...this.settings.stamp, ...(patch.stamp ?? {}) },
    };
    await this.saveData(this.settings);
    this.notifyViews();
  }

  async rescan(): Promise<void> {
    await this.scanner.rescan();
    void this.materialiseSchedules();
  }

  /** Debounced rescan for settings that feed the parser. */
  scheduleRescan(delay = 300): void {
    if (this.rescanTimer !== null) window.clearTimeout(this.rescanTimer);
    this.rescanTimer = window.setTimeout(() => {
      this.rescanTimer = null;
      void this.rescan();
    }, delay);
  }

  async setTaskStatus(task: { filePath: string; line: number; raw: string }, status: TaskStatus): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(task.filePath);
    if (!(file instanceof TFile)) {
      new Notice("任务树：找不到这条任务所在的笔记");
      return;
    }
    try {
      const content = await this.app.vault.read(file);
      const writeSettings = {
        markers: this.settings.markers,
        stamp: this.settings.stamp,
      };
      const spawnNext =
        this.settings.recurringTasks &&
        status === "done" &&
        buildNextOccurrenceLine(task.raw, writeSettings) !== null;
      const next = rewriteFileContent(
        content,
        task.line,
        task.raw,
        status,
        writeSettings,
        new Date(),
        { spawnNext: this.settings.recurringTasks },
      );
      if (next === null) {
        new Notice("任务内容已变化，已重新读取");
        await this.scanner.refreshFile(task.filePath);
        return;
      }
      await this.app.vault.modify(file, next);
      await this.scanner.refreshFile(task.filePath);
      if (spawnNext) new Notice("任务树：已生成下一次任务");
    } catch (error) {
      console.error("[task-forest] failed to update task", error);
      new Notice("任务树：写入笔记失败，请查看控制台");
    }
  }

  /** The note that stores scheduled task definitions, when configured. */
  getScheduleFile(): TFile | null {
    const path = this.settings.scheduleFile;
    if (!path) return null;
    const file = this.app.vault.getAbstractFileByPath(path);
    return file instanceof TFile ? file : null;
  }

  /** Create the schedule note on demand so the manager always has a target. */
  async ensureScheduleFile(): Promise<TFile | null> {
    const path = this.settings.scheduleFile;
    if (!path) return null;
    const existing = this.getScheduleFile();
    if (existing) return existing;
    const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    if (folder) {
      try {
        await this.app.vault.createFolder(folder);
      } catch {
        // Folder already exists.
      }
    }
    try {
      return await this.app.vault.create(
        path,
        `# 定时任务\n\n${renderScheduleBlock([])}\n`,
      );
    } catch (error) {
      console.error("[task-forest] cannot create schedule note", error);
      new Notice("任务树：无法创建定时任务页面");
      return null;
    }
  }

  async readSchedules(): Promise<ScheduleDefinition[]> {
    const file = this.getScheduleFile();
    if (!file) return [];
    const content = await this.app.vault.read(file);
    return findScheduleBlock(content)?.definitions ?? [];
  }

  async saveSchedules(definitions: ScheduleDefinition[]): Promise<void> {
    const file = await this.ensureScheduleFile();
    if (!file) {
      new Notice("任务树：请先在设置里选择定时任务页面");
      return;
    }
    const content = await this.app.vault.read(file);
    const next = writeScheduleBlock(content, definitions);
    if (next === content) return;
    await this.app.vault.modify(file, next);
    await this.scanner.refreshFile(file.path);
  }

  /**
   * Write the tasks that came due since the last check into the schedule note.
   * Throttled because rescans are frequent; pass `force` for explicit checks.
   */
  async materialiseSchedules(force = false): Promise<void> {
    if (this.materialising) return;
    const file = this.getScheduleFile();
    if (!file) return;
    if (!force && Date.now() - this.lastMaterialiseAt < 60_000) return;
    this.materialising = true;
    this.lastMaterialiseAt = Date.now();
    try {
      const content = await this.app.vault.read(file);
      const result = materialiseContent(content, isoToday());
      if (result.content === content) return;
      await this.app.vault.modify(file, result.content);
      if (result.generated.length > 0) {
        new Notice(`任务树：已生成 ${result.generated.length} 条定时任务`);
      }
      await this.scanner.refreshFile(file.path);
    } catch (error) {
      console.error("[task-forest] failed to materialise schedules", error);
    } finally {
      this.materialising = false;
    }
  }

  openScheduleManager(): void {
    new ScheduleModal(this.app, this).open();
  }

  private markdownLeaf(): WorkspaceLeaf {
    const { workspace } = this.app;
    const active = workspace.getActiveViewOfType(MarkdownView);
    if (active) return active.leaf;
    const leaves = workspace.getLeavesOfType("markdown");
    return leaves[0] ?? workspace.getLeaf("tab");
  }

  async openTask(task: { filePath: string; line: number }): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(task.filePath);
    if (!(file instanceof TFile)) return;
    const leaf = this.markdownLeaf();
    await leaf.openFile(file);
    await this.app.workspace.revealLeaf(leaf);
    const view = leaf.view;
    if (view instanceof MarkdownView) {
      const position = { line: task.line, ch: 0 };
      view.editor.setCursor(position);
      view.editor.scrollIntoView({ from: position, to: position }, true);
      view.editor.focus();
    }
  }

  async openFile(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile)) return;
    const leaf = this.markdownLeaf();
    await leaf.openFile(file);
    await this.app.workspace.revealLeaf(leaf);
  }

  async openWikilink(target: string, sourcePath = ""): Promise<void> {
    if (!target.trim()) return;
    await this.app.workspace.openLinkText(target, sourcePath, false);
  }

  openSettings(): void {
    const settingApi = (
      this.app as unknown as {
        setting?: { open(): void; openTabById(id: string): void };
      }
    ).setting;
    settingApi?.open();
    if (typeof settingApi?.openTabById === "function") {
      settingApi.openTabById(this.manifest.id);
    }
  }

  private async loadSettings(): Promise<void> {
    this.settings = mergeSettings(await this.loadData());
  }
}
