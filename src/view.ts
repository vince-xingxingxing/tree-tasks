import {
  ItemView,
  MarkdownView,
  Menu,
  Notice,
  TFile,
  WorkspaceLeaf,
  setIcon,
} from "obsidian";
import type TaskForestPlugin from "./main";
import { VIEW_TYPE } from "./constants";
import type {
  GroupBy,
  ParsedTask,
  TaskStatus,
  TreeResult,
} from "./types";
import {
  GROUP_LABELS,
  STATUS_LABELS,
  STATUS_ORDER,
  baseName,
  hueFor,
  normaliseFolder,
} from "./utils";
import { buildTree } from "./tree";
import type { ScanStats } from "./scanner";
import { renderTree, type TreeCallbacks } from "./ui/render-tree";
import { clear, el, text } from "./ui/dom";
import { FolderSuggest } from "./ui/folder-suggest";

interface PersistedState {
  groupBy: GroupBy;
  statuses: TaskStatus[];
  search: string;
  tag: string | null;
  person: string | null;
  onlyCurrentFile: boolean;
  collapsed: string[];
  manageOpen: boolean;
}

interface ManageDraft {
  includedFolders: string[];
  excludedFolders: string[];
  hideArchived: boolean;
  archiveAfterDays: number;
  hideUntimedArchived: boolean;
}

const GROUP_OPTIONS: GroupBy[] = ["folder", "file", "person", "tag", "status"];

const STATUS_ICONS: Record<TaskStatus, string> = {
  todo: "circle",
  inProgress: "circle-dot",
  done: "check",
  cancelled: "x",
};

function isGroupBy(value: unknown): value is GroupBy {
  return typeof value === "string" && GROUP_OPTIONS.includes(value as GroupBy);
}

function isStatus(value: unknown): value is TaskStatus {
  return (
    value === "todo" ||
    value === "inProgress" ||
    value === "done" ||
    value === "cancelled"
  );
}

export class TaskForestView extends ItemView {
  private state: PersistedState;
  private collapsed = new Set<string>();
  private treeEl!: HTMLElement;
  private footerEl!: HTMLElement;
  private statusRowEl!: HTMLElement;
  private filtersEl!: HTMLElement;
  private subtitleEl!: HTMLElement;
  private ringEl!: HTMLElement;
  private ringLabel!: HTMLElement;
  private searchInput!: HTMLInputElement;
  private clearSearchBtn!: HTMLButtonElement;
  private groupSelect!: HTMLSelectElement;
  private scopeBtn!: HTMLButtonElement;
  private manageBtn!: HTMLButtonElement;
  private refreshBtn!: HTMLButtonElement;
  private manageEl!: HTMLElement;
  private manageDraft: ManageDraft;
  private scheduled = false;
  private searchTimer: number | null = null;
  private manageIncludeChips: HTMLElement | null = null;
  private manageExcludeChips: HTMLElement | null = null;
  private lastFile: TFile | null = null;

  private isMarkdownFile(file: TFile | null): boolean {
    return file?.extension === "md";
  }

  constructor(
    leaf: WorkspaceLeaf,
    private readonly plugin: TaskForestPlugin,
  ) {
    super(leaf);
    const settings = plugin.settings;
    const statuses: TaskStatus[] = ["todo", "inProgress"];
    if (settings.showCompletedByDefault) statuses.push("done");
    if (settings.showCancelledByDefault) statuses.push("cancelled");
    this.state = {
      groupBy: settings.defaultGroupBy,
      statuses,
      search: "",
      tag: null,
      person: null,
      onlyCurrentFile: settings.onlyCurrentFileByDefault,
      collapsed: [],
      manageOpen: false,
    };
    this.manageDraft = {
      includedFolders: [...settings.includedFolders],
      excludedFolders: [...settings.excludedFolders],
      hideArchived: settings.hideArchived,
      archiveAfterDays: settings.archiveAfterDays,
      hideUntimedArchived: settings.hideUntimedArchived,
    };
  }

  getViewType(): string {
    return VIEW_TYPE;
  }

  getDisplayText(): string {
    return "任务树";
  }

  getIcon(): string {
    return "list-tree";
  }

  getState(): Record<string, unknown> {
    return {
      ...this.state,
      collapsed: [...this.collapsed],
    };
  }

  async setState(state: unknown, result: unknown): Promise<void> {
    if (state && typeof state === "object") {
      const raw = state as Partial<PersistedState>;
      if (isGroupBy(raw.groupBy)) this.state.groupBy = raw.groupBy;
      if (Array.isArray(raw.statuses)) {
        const statuses = [
          ...new Set(raw.statuses.filter(isStatus)),
        ];
        if (statuses.length > 0) this.state.statuses = statuses;
      }
      if (typeof raw.search === "string") this.state.search = raw.search;
      this.state.tag = typeof raw.tag === "string" ? raw.tag : null;
      this.state.person =
        typeof raw.person === "string" ? raw.person : null;
      if (typeof raw.onlyCurrentFile === "boolean") {
        this.state.onlyCurrentFile = raw.onlyCurrentFile;
      }
      if (typeof raw.manageOpen === "boolean") {
        this.state.manageOpen = raw.manageOpen;
      }
      if (Array.isArray(raw.collapsed)) {
        this.collapsed = new Set(
          raw.collapsed.filter((key): key is string => typeof key === "string"),
        );
      }
    }
    if (this.treeEl) this.scheduleRefresh();
    // `result` is intentionally ignored; state is restored internally.
    void result;
  }

  async onOpen(): Promise<void> {
    this.contentEl.addClass("task-forest-view");
    this.contentEl.empty();
    const initial = this.app.workspace.getActiveFile();
    this.lastFile = this.isMarkdownFile(initial)
      ? initial
      : this.findMarkdownFile();
    this.buildShell();
    if (this.state.manageOpen) {
      this.manageEl.classList.add("is-open");
      this.manageBtn.classList.add("is-active");
      this.buildManage();
    }
    this.renderAll();
    this.registerEvent(
      this.app.workspace.on("active-leaf-change", () => {
        const active = this.app.workspace.getActiveFile();
        if (this.isMarkdownFile(active)) this.lastFile = active;
        if (this.state.onlyCurrentFile) this.scheduleRefresh();
      }),
    );
    this.registerEvent(
      this.app.workspace.on("file-open", (file) => {
        if (this.isMarkdownFile(file)) this.lastFile = file;
        if (this.state.onlyCurrentFile) this.scheduleRefresh();
      }),
    );
  }

  async onClose(): Promise<void> {
    if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
  }

  /** Called by the plugin whenever the scanner has new data. */
  scheduleRefresh(): void {
    if (this.scheduled) return;
    this.scheduled = true;
    window.requestAnimationFrame(() => {
      this.scheduled = false;
      this.renderAll();
    });
  }

  private buildShell(): void {
    const root = this.contentEl;
    root.addClass("tf-root");

    const header = el("header", "tf-header", root);
    const hero = el("div", "tf-hero", header);
    const heroMain = el("div", "tf-hero-main", hero);
    const eyebrow = el("div", "tf-eyebrow", heroMain);
    text(eyebrow, "TASK FOREST");
    const heading = el("h1", "tf-heading", heroMain);
    text(heading, "任务树");
    this.subtitleEl = el("div", "tf-subtitle", heroMain);
    text(this.subtitleEl, "正在扫描你的库…");

    this.ringEl = el("div", "tf-ring", hero);
    this.ringEl.style.setProperty("--tf-progress", "0%");
    const ringInner = el("div", "tf-ring-inner", this.ringEl);
    this.ringLabel = el("span", "tf-ring-label", ringInner);
    text(this.ringLabel, "0%");

    const toolbar = el("div", "tf-toolbar", header);
    const search = el("label", "tf-search", toolbar);
    const searchIcon = el("span", "tf-search-icon", search);
    setIcon(searchIcon, "search");
    this.searchInput = el("input", "tf-search-input", search);
    this.searchInput.type = "search";
    this.searchInput.placeholder = "搜索任务、标签、人物…";
    this.searchInput.spellcheck = false;
    this.searchInput.value = this.state.search;
    this.searchInput.addEventListener("input", () => {
      this.state.search = this.searchInput.value;
      this.updateSearchClear();
      if (this.searchTimer !== null) window.clearTimeout(this.searchTimer);
      this.searchTimer = window.setTimeout(() => {
        this.searchTimer = null;
        this.scheduleRefresh();
      }, 140);
    });
    this.searchInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        this.searchInput.value = "";
        this.state.search = "";
        this.updateSearchClear();
        this.scheduleRefresh();
      }
      if (event.key === "Enter") this.scheduleRefresh();
    });
    this.clearSearchBtn = el("button", "tf-search-clear", search);
    this.clearSearchBtn.type = "button";
    this.clearSearchBtn.title = "清除搜索";
    setIcon(this.clearSearchBtn, "x");
    this.clearSearchBtn.addEventListener("click", (event) => {
      event.preventDefault();
      this.searchInput.value = "";
      this.state.search = "";
      this.updateSearchClear();
      this.scheduleRefresh();
      this.searchInput.focus();
    });
    this.updateSearchClear();

    const groupWrap = el("label", "tf-select-wrap", toolbar);
    groupWrap.title = "分组方式";
    const groupIcon = el("span", "tf-select-icon", groupWrap);
    setIcon(groupIcon, "list-tree");
    this.groupSelect = el("select", "tf-select", groupWrap);
    for (const group of GROUP_OPTIONS) {
      const option = el("option", "", this.groupSelect);
      option.value = group;
      option.textContent = GROUP_LABELS[group];
    }
    this.groupSelect.value = this.state.groupBy;
    this.groupSelect.addEventListener("change", () => {
      const value = this.groupSelect.value;
      if (isGroupBy(value)) {
        this.state.groupBy = value;
        this.scheduleRefresh();
      }
    });

    this.scopeBtn = this.iconButton(
      toolbar,
      "file-text",
      "仅显示当前笔记中的任务",
      () => {
        if (!this.resolveCurrentFile()) {
          new Notice("请先打开一个笔记");
          return;
        }
        this.state.onlyCurrentFile = !this.state.onlyCurrentFile;
        this.scheduleRefresh();
      },
    );

    this.manageBtn = this.iconButton(
      toolbar,
      "sliders-horizontal",
      "扫描与归档管理",
      () => {
        this.state.manageOpen = !this.state.manageOpen;
        this.manageEl.classList.toggle("is-open", this.state.manageOpen);
        this.manageBtn.toggleClass("is-active", this.state.manageOpen);
        if (this.state.manageOpen) this.buildManage();
        else clear(this.manageEl);
      },
    );

    this.refreshBtn = this.iconButton(
      toolbar,
      "refresh-cw",
      "重新扫描",
      () => {
        void this.plugin.rescan();
      },
    );

    this.statusRowEl = el("div", "tf-status-row", header);
    this.filtersEl = el("div", "tf-active-filters", header);

    this.manageEl = el("section", "tf-manage", root);

    const treeWrap = el("div", "tf-tree-wrap", root);
    this.treeEl = el("div", "tf-tree-host", treeWrap);

    this.footerEl = el("footer", "tf-footer", root);
  }

  private iconButton(
    parent: HTMLElement,
    name: string,
    label: string,
    onClick: () => void,
  ): HTMLButtonElement {
    const button = el("button", "tf-icon-btn", parent);
    button.type = "button";
    button.title = label;
    button.setAttribute("aria-label", label);
    setIcon(button, name);
    button.addEventListener("click", onClick);
    return button;
  }

  private updateSearchClear(): void {
    if (!this.clearSearchBtn) return;
    this.clearSearchBtn.classList.toggle(
      "is-visible",
      this.searchInput.value.length > 0,
    );
  }

  private findMarkdownFile(): TFile | null {
    for (const leaf of this.app.workspace.getLeavesOfType("markdown")) {
      const view = leaf.view;
      if (view instanceof MarkdownView && view.file) return view.file;
    }
    return null;
  }

  /**
   * When the task view itself is active there is no active file, so keep the
   * last note the user was looking at for the "current note only" scope.
   */
  private resolveCurrentFile(): TFile | null {
    const active = this.app.workspace.getActiveFile();
    if (this.isMarkdownFile(active)) return active;
    return this.lastFile ?? this.findMarkdownFile();
  }

  private buildFilterState() {
    const currentFile = this.resolveCurrentFile();
    return {
      statuses: [...this.state.statuses],
      search: this.state.search,
      tag: this.state.tag,
      person: this.state.person,
      filePath:
        this.state.onlyCurrentFile && currentFile ? currentFile.path : null,
      hideArchived: this.plugin.settings.hideArchived,
      archiveAfterDays: this.plugin.settings.archiveAfterDays,
      hideUntimedArchived: this.plugin.settings.hideUntimedArchived,
      now: Date.now(),
    };
  }

  private renderAll(): void {
    if (!this.treeEl) return;
    this.contentEl.style.setProperty(
      "--tf-task-line-height",
      String(this.plugin.settings.lineHeight),
    );
    this.contentEl.style.setProperty(
      "--tf-folder-path-bg",
      this.plugin.settings.folderPathColor,
    );
    this.contentEl.classList.toggle(
      "tf-folder-shade-off",
      !this.plugin.settings.folderPathShade,
    );
    const tasks = this.plugin.scanner.getTasks();
    const stats = this.plugin.scanner.getStats();
    const filter = this.buildFilterState();
    const result = buildTree(tasks, this.state.groupBy, filter);

    this.updateHeader(result, stats.scanning, tasks.length);
    this.renderStatusRow(result);
    this.renderActiveFilters();
    this.scopeBtn.classList.toggle(
      "is-active",
      this.state.onlyCurrentFile,
    );
    this.manageBtn.classList.toggle("is-active", this.state.manageOpen);
    this.refreshBtn.classList.toggle("is-spinning", stats.scanning);
    this.refreshBtn.disabled = stats.scanning;

    clear(this.treeEl);
    if (stats.scanning && tasks.length === 0) {
      this.renderLoading();
    } else if (tasks.length === 0) {
      this.renderEmptyLibrary();
    } else if (result.visibleTasks.length === 0) {
      this.renderEmptyFilter(result);
    } else {
      renderTree(this.treeEl, result.nodes, this.callbacks(), {
        collapsed: this.collapsed,
        now: filter.now,
        showUpdated: this.plugin.settings.stamp.showInView,
        urgentMode: this.plugin.settings.urgentMode,
        urgentDays: this.plugin.settings.urgentDays,
        showFilePaths: this.state.groupBy === "file",
      });
    }

    this.renderFooter(stats);
  }

  private updateHeader(
    result: TreeResult,
    scanning: boolean,
    totalTasks: number,
  ): void {
    const counts = result.baseCounts;
    clear(this.subtitleEl);
    if (totalTasks === 0) {
      text(this.subtitleEl, scanning ? "正在扫描你的库…" : "还没有收集到任务");
    } else {
      text(
        this.subtitleEl,
        `${counts.total} 个任务 · ${counts.todo + counts.inProgress} 个未完成`,
      );
      if (counts.cancelled > 0) {
        text(this.subtitleEl, ` · ${counts.cancelled} 个已取消`);
      }
      if (scanning) text(this.subtitleEl, " · 正在扫描…");
    }
    const percent =
      counts.total > 0 ? Math.round((counts.done / counts.total) * 100) : 0;
    this.ringEl.style.setProperty("--tf-progress", `${percent}%`);
    this.ringEl.title = `${counts.done} / ${counts.total} 已完成`;
    this.ringLabel.textContent = counts.total > 0 ? `${percent}%` : "—";
  }

  private renderStatusRow(result: TreeResult): void {
    clear(this.statusRowEl);
    const counts = result.baseCounts;
    const allActive = this.state.statuses.length === STATUS_ORDER.length;
    const all = el(
      "button",
      `tf-pill tf-pill--all${allActive ? " is-active" : ""}`,
      this.statusRowEl,
    );
    all.type = "button";
    text(all, "全部");
    const allCount = el("span", "tf-pill-count", all);
    text(allCount, String(counts.total));
    all.addEventListener("click", () => {
      this.state.statuses = [...STATUS_ORDER];
      this.scheduleRefresh();
    });

    for (const status of STATUS_ORDER) {
      const active = this.state.statuses.includes(status);
      const button = el(
        "button",
        `tf-pill tf-pill--${status}${active ? " is-active" : ""}`,
        this.statusRowEl,
      );
      button.type = "button";
      const dot = el("span", `tf-pill-dot tf-status-dot--${status}`, button);
      void dot;
      text(button, STATUS_LABELS[status]);
      const count = el("span", "tf-pill-count", button);
      text(count, String(counts[status]));
      button.title = active
        ? `隐藏${STATUS_LABELS[status]}任务`
        : `显示${STATUS_LABELS[status]}任务`;
      button.addEventListener("click", () => {
        const enabled = new Set(this.state.statuses);
        if (enabled.has(status)) enabled.delete(status);
        else enabled.add(status);
        this.state.statuses = STATUS_ORDER.filter((entry) => enabled.has(entry));
        this.scheduleRefresh();
      });
    }
  }

  private renderActiveFilters(): void {
    clear(this.filtersEl);
    const chips: HTMLElement[] = [];

    if (this.state.tag) {
      const chip = el("div", "tf-active-filter tf-active-filter--tag", this.filtersEl);
      chip.style.setProperty("--tf-hue", String(hueFor(this.state.tag)));
      text(chip, `#${this.state.tag}`);
      this.removeFilterButton(chip, () => {
        this.state.tag = null;
        this.scheduleRefresh();
      });
      chips.push(chip);
    }

    if (this.state.person) {
      const chip = el(
        "div",
        "tf-active-filter tf-active-filter--person",
        this.filtersEl,
      );
      chip.style.setProperty("--tf-hue", String(hueFor(this.state.person)));
      const avatar = el("span", "tf-avatar tf-avatar--inline", chip);
      text(avatar, Array.from(this.state.person)[0]?.toUpperCase() ?? "?");
      text(chip, this.state.person);
      this.removeFilterButton(chip, () => {
        this.state.person = null;
        this.scheduleRefresh();
      });
      chips.push(chip);
    }

    const currentFile = this.resolveCurrentFile();
    if (this.state.onlyCurrentFile && currentFile) {
      const chip = el("div", "tf-active-filter tf-active-filter--file", this.filtersEl);
      const fileIcon = el("span", "tf-active-filter-icon", chip);
      setIcon(fileIcon, "file-text");
      text(chip, baseName(currentFile.path));
      this.removeFilterButton(chip, () => {
        this.state.onlyCurrentFile = false;
        this.scheduleRefresh();
      });
      chips.push(chip);
    }

    if (chips.length > 0) {
      const clearAll = el("button", "tf-clear-filters", this.filtersEl);
      clearAll.type = "button";
      text(clearAll, "清除筛选");
      clearAll.addEventListener("click", () => {
        this.state.tag = null;
        this.state.person = null;
        this.state.onlyCurrentFile = false;
        this.scheduleRefresh();
      });
    }
    this.filtersEl.classList.toggle("is-empty", chips.length === 0);
  }

  private removeFilterButton(
    chip: HTMLElement,
    onRemove: () => void,
  ): void {
    const remove = el("button", "tf-active-filter-remove", chip);
    remove.type = "button";
    remove.title = "移除筛选";
    setIcon(remove, "x");
    remove.addEventListener("click", onRemove);
  }

  private callbacks(): TreeCallbacks {
    return {
      onCycleStatus: (task) => {
        const index = STATUS_ORDER.indexOf(task.status);
        const next = STATUS_ORDER[(index + 1) % STATUS_ORDER.length];
        void this.plugin.setTaskStatus(task, next);
      },
      onToggleCollapse: (key) => {
        if (this.collapsed.has(key)) this.collapsed.delete(key);
        else this.collapsed.add(key);
        this.scheduleRefresh();
      },
      onOpenTask: (task) => {
        void this.plugin.openTask(task);
      },
      onOpenFile: (path) => {
        void this.plugin.openFile(path);
      },
      onTag: (tag) => {
        this.state.tag = tag;
        this.scheduleRefresh();
      },
      onPerson: (person) => {
        this.state.person = person;
        this.scheduleRefresh();
      },
      onWikilink: (target, sourcePath) => {
        void this.plugin.openWikilink(target, sourcePath);
      },
      onMenu: (task, event) => this.openTaskMenu(task, event),
    };
  }

  private openTaskMenu(task: ParsedTask, event: MouseEvent): void {
    const menu = new Menu();
    for (const status of STATUS_ORDER) {
      menu.addItem((item) =>
        item
          .setTitle(`标记为${STATUS_LABELS[status]}`)
          .setIcon(STATUS_ICONS[status])
          .setChecked(task.status === status)
          .onClick(() => {
            void this.plugin.setTaskStatus(task, status);
          }),
      );
    }
    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle("打开所在笔记")
        .setIcon("file-text")
        .onClick(() => {
          void this.plugin.openTask(task);
        }),
    );
    menu.addItem((item) =>
      item
        .setTitle("复制任务文本")
        .setIcon("copy")
        .onClick(() => {
          void navigator.clipboard
            ?.writeText(task.raw)
            .then(() => new Notice("已复制任务文本"))
            .catch(() => new Notice("复制失败，请检查剪贴板权限"));
        }),
    );
    if (task.blockId) {
      menu.addItem((item) =>
        item
          .setTitle("复制块引用")
          .setIcon("link")
          .onClick(() => {
            void navigator.clipboard
              ?.writeText(`![[${task.filePath}#^${task.blockId}]]`)
              .then(() => new Notice("已复制块引用"))
              .catch(() => new Notice("复制失败，请检查剪贴板权限"));
          }),
      );
    }
    menu.addSeparator();
    menu.addItem((item) =>
      item
        .setTitle("按此标签筛选")
        .setIcon("tag")
        .setDisabled(task.tags.length === 0)
        .onClick(() => {
          if (task.tags[0]) {
            this.state.tag = task.tags[0];
            this.scheduleRefresh();
          }
        }),
    );
    menu.addItem((item) =>
      item
        .setTitle("按此人物筛选")
        .setIcon("user")
        .setDisabled(task.people.length === 0)
        .onClick(() => {
          if (task.people[0]) {
            this.state.person = task.people[0];
            this.scheduleRefresh();
          }
        }),
    );
    menu.showAtMouseEvent(event);
  }

  private renderLoading(): void {
    const wrap = el("div", "tf-empty tf-loading", this.treeEl);
    const spinner = el("div", "tf-spinner", wrap);
    void spinner;
    const title = el("div", "tf-empty-title", wrap);
    text(title, "正在扫描你的库…");
    const hint = el("div", "tf-empty-hint", wrap);
    text(hint, "第一次打开需要一点时间，之后会增量更新。");
  }

  private renderEmptyLibrary(): void {
    const wrap = el("div", "tf-empty", this.treeEl);
    const iconWrap = el("div", "tf-empty-icon", wrap);
    setIcon(iconWrap, "list-tree");
    const title = el("div", "tf-empty-title", wrap);
    text(title, "还没有任务");
    const hint = el("div", "tf-empty-hint", wrap);
    text(
      hint,
      "在任意笔记里写下一条复选框任务，它就会自动长在这棵树里。",
    );
    const sample = el("div", "tf-empty-sample", wrap);
    for (const line of [
      "- [ ] 写一份方案 #工作 @张三 📅 2026-12-12",
      "- [...] 正在推进的事情",
      "- [/] 这次不做了",
      "- [x] 已经完成的事情",
    ]) {
      const row = el("code", "tf-empty-sample-line", sample);
      text(row, line);
    }
    const actions = el("div", "tf-empty-actions", wrap);
    const rescan = el("button", "tf-btn tf-btn--primary", actions);
    rescan.type = "button";
    text(rescan, "重新扫描");
    rescan.addEventListener("click", () => void this.plugin.rescan());
    const settings = el("button", "tf-btn", actions);
    settings.type = "button";
    text(settings, "打开设置");
    settings.addEventListener("click", () => this.plugin.openSettings());
  }

  private renderEmptyFilter(result: TreeResult): void {
    const wrap = el("div", "tf-empty", this.treeEl);
    const iconWrap = el("div", "tf-empty-icon", wrap);
    setIcon(iconWrap, "filter-x");
    const title = el("div", "tf-empty-title", wrap);
    text(title, "没有匹配的任务");
    const hint = el("div", "tf-empty-hint", wrap);
    text(
      hint,
      result.baseCounts.total > 0
        ? `${result.baseCounts.total} 个任务符合搜索与范围，但当前状态筛选把它们都藏起来了。`
        : "试试调整搜索关键词、标签、人物或状态筛选。",
    );
    const actions = el("div", "tf-empty-actions", wrap);
    const enable = el("button", "tf-btn tf-btn--primary", actions);
    enable.type = "button";
    text(enable, "显示全部状态");
    enable.addEventListener("click", () => {
      this.state.statuses = [...STATUS_ORDER];
      this.scheduleRefresh();
    });
    if (this.state.search || this.state.tag || this.state.person) {
      const clearFilters = el("button", "tf-btn", actions);
      clearFilters.type = "button";
      text(clearFilters, "清除搜索与筛选");
      clearFilters.addEventListener("click", () => {
        this.state.search = "";
        this.state.tag = null;
        this.state.person = null;
        this.searchInput.value = "";
        this.updateSearchClear();
        this.scheduleRefresh();
      });
    }
  }

  private renderFooter(stats: ScanStats): void {
    clear(this.footerEl);
    const left = el("span", "tf-footer-stat", this.footerEl);
    text(
      left,
      stats.scanning
        ? "正在增量扫描…"
        : `扫描 ${stats.files} 个文件 · ${stats.tasks} 个任务`,
    );
    if (stats.excludedFiles > 0) {
      const excluded = el("span", "tf-footer-stat", this.footerEl);
      text(excluded, `未纳入扫描 ${stats.excludedFiles} 个文件`);
      excluded.title = "可在“扫描与归档管理”中调整包含/排除文件夹";
    }
    if (stats.scannedAt > 0) {
      const time = el("span", "tf-footer-stat tf-footer-time", this.footerEl);
      text(
        time,
        `更新于 ${new Date(stats.scannedAt).toLocaleTimeString("zh-CN", {
          hour: "2-digit",
          minute: "2-digit",
        })}`,
      );
    }
  }

  private buildManage(): void {
    if (!this.manageEl) return;
    clear(this.manageEl);
    if (!this.state.manageOpen) return;
    this.manageDraft = {
      includedFolders: [...this.plugin.settings.includedFolders],
      excludedFolders: [...this.plugin.settings.excludedFolders],
      hideArchived: this.plugin.settings.hideArchived,
      archiveAfterDays: this.plugin.settings.archiveAfterDays,
      hideUntimedArchived: this.plugin.settings.hideUntimedArchived,
    };

    const head = el("div", "tf-manage-head", this.manageEl);
    const headText = el("div", "", head);
    const title = el("div", "tf-manage-title", headText);
    text(title, "扫描与归档管理");
    const desc = el("div", "tf-manage-desc", headText);
    text(desc, "分别设置要包含和排除的文件夹，并隐藏搁置太久的已完成任务。");
    const close = el("button", "tf-icon-btn", head);
    close.type = "button";
    close.title = "关闭管理面板";
    setIcon(close, "x");
    close.addEventListener("click", () => {
      this.state.manageOpen = false;
      this.manageEl.classList.remove("is-open");
      this.manageBtn.classList.remove("is-active");
      clear(this.manageEl);
    });

    const sections = el("div", "tf-manage-grid", this.manageEl);
    const folderSection = el("div", "tf-manage-section", sections);
    const folderTitle = el("div", "tf-manage-label", folderSection);
    text(folderTitle, "扫描范围");
    const folderHint = el("div", "tf-manage-hint", folderSection);
    text(
      folderHint,
      "包含列表留空时扫描全库；设置后只读取这些文件夹。排除始终优先。",
    );
    this.manageFolderBlock(
      folderSection,
      "includedFolders",
      "仅包含（留空 = 全部）",
      "输入或选择要包含的文件夹…",
      "未指定，当前扫描全库",
      "folder",
    );
    this.manageFolderBlock(
      folderSection,
      "excludedFolders",
      "排除（优先）",
      "输入或选择要排除的文件夹…",
      "未排除任何文件夹",
      "folder-x",
    );

    const archiveSection = el("div", "tf-manage-section", sections);
    const archiveTitle = el("div", "tf-manage-label", archiveSection);
    text(archiveTitle, "归档隐藏");
    const archiveHint = el("div", "tf-manage-hint", archiveSection);
    text(
      archiveHint,
      "依据任务最后的更新时间判断；没有时间戳的任务默认保留。",
    );

    const toggle = el("label", "tf-check-line", archiveSection);
    const toggleInput = el("input", "", toggle);
    toggleInput.type = "checkbox";
    toggleInput.checked = this.manageDraft.hideArchived;
    text(toggle, "隐藏完成 / 取消超过指定天数的任务");
    const daysRow = el("label", "tf-days-row", archiveSection);
    const daysInput = el("input", "tf-number", daysRow);
    daysInput.type = "number";
    daysInput.min = "1";
    daysInput.max = "3650";
    daysInput.value = String(this.manageDraft.archiveAfterDays);
    daysInput.disabled = !this.manageDraft.hideArchived;
    text(daysRow, "天");
    const untimed = el("label", "tf-check-line", archiveSection);
    const untimedInput = el("input", "", untimed);
    untimedInput.type = "checkbox";
    untimedInput.checked = this.manageDraft.hideUntimedArchived;
    untimedInput.disabled = !this.manageDraft.hideArchived;
    text(untimed, "同时隐藏没有更新时间的已完成 / 取消任务");

    toggleInput.addEventListener("change", () => {
      this.manageDraft.hideArchived = toggleInput.checked;
      daysInput.disabled = !toggleInput.checked;
      untimedInput.disabled = !toggleInput.checked;
    });
    daysInput.addEventListener("change", () => {
      const parsed = Number(daysInput.value);
      this.manageDraft.archiveAfterDays =
        Number.isFinite(parsed) && parsed >= 1
          ? Math.min(3650, Math.round(parsed))
          : this.plugin.settings.archiveAfterDays;
      daysInput.value = String(this.manageDraft.archiveAfterDays);
    });
    untimedInput.addEventListener("change", () => {
      this.manageDraft.hideUntimedArchived = untimedInput.checked;
    });

    const actions = el("div", "tf-manage-actions", this.manageEl);
    const save = el("button", "tf-btn tf-btn--primary", actions);
    save.type = "button";
    text(save, "保存并重新扫描");
    save.addEventListener("click", () => {
      void this.saveManage();
    });
    const reset = el("button", "tf-btn", actions);
    reset.type = "button";
    text(reset, "撤销更改");
    reset.addEventListener("click", () => this.buildManage());
    const more = el("button", "tf-btn tf-btn--ghost", actions);
    more.type = "button";
    text(more, "打开完整设置");
    more.addEventListener("click", () => this.plugin.openSettings());
  }

  private manageFolderBlock(
    parent: HTMLElement,
    kind: "includedFolders" | "excludedFolders",
    title: string,
    placeholder: string,
    emptyText: string,
    icon: string,
  ): void {
    const block = el("div", "tf-manage-folder-block", parent);
    text(el("div", "tf-manage-sublabel", block), title);
    const chips = el("div", "tf-folder-chips", block);
    if (kind === "includedFolders") this.manageIncludeChips = chips;
    else this.manageExcludeChips = chips;
    chips.dataset.emptyText = emptyText;
    chips.dataset.icon = icon;
    this.renderManageChips(kind);

    const addRow = el("div", "tf-folder-add", block);
    const input = el("input", "tf-input", addRow);
    input.type = "text";
    input.placeholder = placeholder;
    const add = (): void => {
      this.addManageFolder(kind, input.value);
      input.value = "";
    };
    new FolderSuggest(this.app, input, (folder) => {
      this.addManageFolder(kind, folder);
      input.value = "";
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        add();
      }
    });
    const addButton = el("button", "tf-btn tf-btn--small", addRow);
    addButton.type = "button";
    text(addButton, "添加");
    addButton.addEventListener("click", add);
  }

  private renderManageChips(
    kind: "includedFolders" | "excludedFolders",
  ): void {
    const container =
      kind === "includedFolders"
        ? this.manageIncludeChips
        : this.manageExcludeChips;
    if (!container) return;
    clear(container);
    const folders = this.manageDraft[kind];
    if (folders.length === 0) {
      const empty = el("span", "tf-manage-empty", container);
      text(empty, container.dataset.emptyText ?? "未设置");
      return;
    }
    const iconName = container.dataset.icon ?? "folder";
    for (const folder of folders) {
      const chip = el("div", "tf-folder-chip", container);
      const folderIcon = el("span", "tf-folder-chip-icon", chip);
      setIcon(folderIcon, iconName);
      text(chip, folder);
      const remove = el("button", "tf-folder-chip-remove", chip);
      remove.type = "button";
      remove.title = `移除 ${folder}`;
      setIcon(remove, "x");
      remove.addEventListener("click", () => {
        this.manageDraft[kind] = this.manageDraft[kind].filter(
          (entry) => entry !== folder,
        );
        this.renderManageChips(kind);
      });
    }
  }

  private addManageFolder(
    kind: "includedFolders" | "excludedFolders",
    folder: string,
  ): void {
    const normalised = normaliseFolder(folder);
    if (!normalised) return;
    const folders = this.manageDraft[kind];
    if (
      folders.some(
        (entry) => entry.toLowerCase() === normalised.toLowerCase(),
      )
    ) {
      new Notice("这个文件夹已经在列表里了");
      return;
    }
    const otherKind =
      kind === "includedFolders" ? "excludedFolders" : "includedFolders";
    if (
      this.manageDraft[otherKind].some(
        (entry) => entry.toLowerCase() === normalised.toLowerCase(),
      )
    ) {
      new Notice("该文件夹同时出现在包含和排除列表中；排除会优先生效");
    }
    this.manageDraft[kind] = [...folders, normalised];
    this.renderManageChips(kind);
  }

  private async saveManage(): Promise<void> {
    await this.plugin.updateSettings({
      includedFolders: [...this.manageDraft.includedFolders],
      excludedFolders: [...this.manageDraft.excludedFolders],
      hideArchived: this.manageDraft.hideArchived,
      archiveAfterDays: this.manageDraft.archiveAfterDays,
      hideUntimedArchived: this.manageDraft.hideUntimedArchived,
    });
    new Notice("任务树：扫描设置已保存，正在重新扫描");
    this.state.manageOpen = false;
    this.manageEl.classList.remove("is-open");
    this.manageBtn.classList.remove("is-active");
    clear(this.manageEl);
    await this.plugin.rescan();
    this.scheduleRefresh();
  }
}

