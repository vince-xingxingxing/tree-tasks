import { App, EventRef, TFile, TFolder } from "obsidian";
import type { ParsedTask, TaskForestSettings } from "./types";
import { parseContent, parseSettingsFrom } from "./parser";
import { isPathExcluded, isPathIncluded } from "./utils";

const REFRESH_DELAY = 220;
const CONCURRENCY = 12;

export interface ScanStats {
  files: number;
  totalMarkdownFiles: number;
  excludedFiles: number;
  tasks: number;
  scannedAt: number;
  scanning: boolean;
}

/**
 * Keeps a parsed task cache per markdown file and patches it on vault events.
 * The rest of the plugin only ever sees {@link ParsedTask} objects.
 */
export class TaskScanner {
  private cache = new Map<string, ParsedTask[]>();
  private timers = new Map<string, number>();
  private refs: EventRef[] = [];
  private disposed = false;
  private scanToken = 0;

  files = 0;
  totalMarkdownFiles = 0;
  excludedFiles = 0;
  scannedAt = 0;
  scanning = false;

  constructor(
    private readonly app: App,
    private readonly getSettings: () => TaskForestSettings,
    private readonly onChange: () => void,
  ) {}

  start(): void {
    this.refs.push(
      this.app.vault.on("create", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.schedule(file.path);
        }
      }),
      this.app.vault.on("modify", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          this.schedule(file.path);
        }
      }),
      this.app.vault.on("delete", (file) => {
        if (file instanceof TFile && file.extension === "md") {
          if (this.cache.delete(file.path)) {
            this.updateCounts();
            this.onChange();
          }
        } else if (file instanceof TFolder) {
          void this.rescan();
        }
      }),
      this.app.vault.on("rename", (file, oldPath) => {
        if (file instanceof TFile && file.extension === "md") {
          this.cache.delete(oldPath);
          this.schedule(file.path);
        } else if (file instanceof TFolder) {
          void this.rescan();
        }
      }),
    );

    this.app.workspace.onLayoutReady(() => {
      void this.rescan();
    });
  }

  stop(): void {
    this.disposed = true;
    for (const timer of this.timers.values()) window.clearTimeout(timer);
    this.timers.clear();
    for (const ref of this.refs) this.app.vault.offref(ref);
    this.refs = [];
  }

  isExcluded(filePath: string): boolean {
    const settings = this.getSettings();
    if (!isPathIncluded(filePath, settings.includedFolders)) return true;
    return isPathExcluded(
      filePath,
      settings.excludedFolders,
      this.app.vault.configDir,
    );
  }

  getTasks(): ParsedTask[] {
    const tasks: ParsedTask[] = [];
    for (const fileTasks of this.cache.values()) tasks.push(...fileTasks);
    tasks.sort(
      (a, b) =>
        a.filePath.localeCompare(b.filePath, "zh-Hans-CN", { numeric: true }) ||
        a.line - b.line,
    );
    return tasks;
  }

  getStats(): ScanStats {
    let tasks = 0;
    for (const fileTasks of this.cache.values()) tasks += fileTasks.length;
    return {
      files: this.files,
      totalMarkdownFiles: this.totalMarkdownFiles,
      excludedFiles: this.excludedFiles,
      tasks,
      scannedAt: this.scannedAt,
      scanning: this.scanning,
    };
  }

  async rescan(): Promise<void> {
    if (this.disposed) return;
    const token = ++this.scanToken;
    this.scanning = true;
    this.onChange();
    for (const timer of this.timers.values()) window.clearTimeout(timer);
    this.timers.clear();

    const allFiles = this.app.vault.getMarkdownFiles();
    const files = allFiles.filter((file) => !this.isExcluded(file.path));
    const next = new Map<string, ParsedTask[]>();
    const settings = parseSettingsFrom(this.getSettings());
    let index = 0;

    const worker = async (): Promise<void> => {
      while (index < files.length) {
        const current = files[index];
        index += 1;
        try {
          const content = await this.app.vault.cachedRead(current);
          next.set(current.path, parseContent(current.path, content, settings));
        } catch (error) {
          console.error(`[task-forest] failed to read ${current.path}`, error);
        }
      }
    };

    const workers = Array.from(
      { length: Math.min(CONCURRENCY, Math.max(files.length, 1)) },
      () => worker(),
    );
    await Promise.all(workers);

    if (this.disposed || token !== this.scanToken) return;

    this.cache = next;
    this.files = files.length;
    this.totalMarkdownFiles = allFiles.length;
    this.excludedFiles = allFiles.length - files.length;
    this.scannedAt = Date.now();
    this.scanning = false;
    this.onChange();
  }

  async refreshFile(path: string): Promise<void> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!(file instanceof TFile) || file.extension !== "md") {
      this.cache.delete(path);
      this.updateCounts();
      this.onChange();
      return;
    }
    if (this.isExcluded(path)) {
      this.cache.delete(path);
      this.updateCounts();
      this.onChange();
      return;
    }
    try {
      const content = await this.app.vault.cachedRead(file);
      this.cache.set(
        path,
        parseContent(path, content, parseSettingsFrom(this.getSettings())),
      );
      this.scannedAt = Date.now();
      this.updateCounts();
    } catch (error) {
      console.error(`[task-forest] failed to refresh ${path}`, error);
    }
    this.onChange();
  }

  private updateCounts(): void {
    this.files = this.cache.size;
    const all = this.app.vault.getMarkdownFiles();
    this.totalMarkdownFiles = all.length;
    this.excludedFiles = all.filter((file) => this.isExcluded(file.path)).length;
  }

  private schedule(path: string): void {
    if (this.disposed) return;
    const existing = this.timers.get(path);
    if (existing !== undefined) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      this.timers.delete(path);
      void this.refreshFile(path);
    }, REFRESH_DELAY);
    this.timers.set(path, timer);
  }
}
