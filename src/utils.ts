import type {
  MarkerConfig,
  ParsedTask,
  StatusCounts,
  TaskForestSettings,
  TaskStatus,
  UrgentMode,
} from "./types";

export const STATUS_ORDER: TaskStatus[] = [
  "todo",
  "inProgress",
  "done",
  "cancelled",
];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: "待办",
  inProgress: "进行中",
  done: "已完成",
  cancelled: "已取消",
};

export const GROUP_LABELS: Record<string, string> = {
  folder: "文件夹",
  file: "文件",
  person: "人物",
  tag: "标签",
  status: "状态",
};

export const DEFAULT_MARKERS: MarkerConfig = {
  todo: " ",
  inProgress: "...",
  done: "x",
  cancelled: "/",
};

export const STAMP_FORMATS = [
  "YYYY-MM-DD HH:mm",
  "YYYY-MM-DD",
  "YYYY/MM/DD HH:mm",
] as const;

export const DEFAULT_SETTINGS: TaskForestSettings = {
  markers: { ...DEFAULT_MARKERS },
  stamp: {
    enabled: true,
    prefix: "🕒",
    format: "YYYY-MM-DD HH:mm",
    showInView: true,
  },
  openOnStartup: true,
  pinTab: true,
  defaultGroupBy: "folder",
  excludedFolders: [".trash"],
  includedFolders: [],
  hideArchived: false,
  archiveAfterDays: 7,
  hideUntimedArchived: false,
  wikilinksAsPeople: false,
  onlyCurrentFileByDefault: false,
  showCompletedByDefault: true,
  showCancelledByDefault: true,
  lineHeight: 1.55,
  urgentMode: "due",
  urgentDays: 3,
  folderPathShade: true,
  folderPathColor: "#e8f2ff",
  recurringTasks: true,
  scheduleFile: "",
};

export function emptyCounts(): StatusCounts {
  return { todo: 0, inProgress: 0, done: 0, cancelled: 0, total: 0 };
}

export function addToCounts(counts: StatusCounts, status: TaskStatus): void {
  counts[status] += 1;
  counts.total += 1;
}

export function mergeCounts(target: StatusCounts, source: StatusCounts): void {
  target.todo += source.todo;
  target.inProgress += source.inProgress;
  target.done += source.done;
  target.cancelled += source.cancelled;
  target.total += source.total;
}

export function countsFor(tasks: ParsedTask[]): StatusCounts {
  const counts = emptyCounts();
  for (const task of tasks) addToCounts(counts, task.status);
  return counts;
}

export function countTaskTree(task: ParsedTask): StatusCounts {
  const counts = emptyCounts();
  const walk = (node: ParsedTask): void => {
    addToCounts(counts, node.status);
    for (const child of node.children) walk(child);
  };
  walk(task);
  return counts;
}

/** Local calendar day as `YYYY-MM-DD`. */
export function isoToday(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function stripLeadingHash(tag: string): string {
  return tag.startsWith("#") ? tag.slice(1) : tag;
}

/** Is `filePath` inside one of the excluded folder paths? */
export function isPathExcluded(
  filePath: string,
  excludedFolders: string[],
  configDir: string,
): boolean {
  const normalised = filePath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (!normalised) return false;
  if (configDir) {
    const dir = configDir.replace(/\\/g, "/").replace(/\/+$/, "");
    if (normalised === dir || normalised.startsWith(`${dir}/`)) return true;
  }
  for (const raw of excludedFolders) {
    const folder = raw
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\/+/, "")
      .replace(/\/+$/, "");
    if (!folder) continue;
    if (normalised === folder || normalised.startsWith(`${folder}/`)) {
      return true;
    }
  }
  return false;
}

/** If the include list is empty everything is eligible; otherwise only matches. */
export function isPathIncluded(
  filePath: string,
  includedFolders: string[],
): boolean {
  if (includedFolders.length === 0) return true;
  const normalised = filePath.replace(/\\/g, "/").replace(/^\/+/, "");
  for (const raw of includedFolders) {
    const folder = raw
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\/+/, "")
      .replace(/\/+$/, "");
    if (!folder) continue;
    if (normalised === folder || normalised.startsWith(`${folder}/`)) {
      return true;
    }
  }
  return false;
}

export function normaliseFolder(value: string): string {
  return value
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+/, "")
    .replace(/\/+$/, "");
}

export function folderOf(filePath: string): string {
  const index = filePath.lastIndexOf("/");
  return index === -1 ? "" : filePath.slice(0, index);
}

export function baseName(filePath: string): string {
  const index = filePath.lastIndexOf("/");
  return index === -1 ? filePath : filePath.slice(index + 1);
}

export function fileStem(filePath: string): string {
  const name = baseName(filePath);
  return name.endsWith(".md") ? name.slice(0, -3) : name;
}

export function normaliseTag(tag: string): string {
  return stripLeadingHash(tag).trim().toLowerCase();
}

/** Stable, pleasant hue (0-359) for a person / tag name. */
export function hueFor(value: string): number {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) | 0;
  }
  return Math.abs(hash) % 360;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function relativeDay(
  timestamp: number,
  now: number,
): { key: string; days: number } {
  const startOfDay = (value: number): number => {
    const date = new Date(value);
    date.setHours(0, 0, 0, 0);
    return date.getTime();
  };
  const days = Math.round((startOfDay(timestamp) - startOfDay(now)) / 86_400_000);
  if (days === 0) return { key: "today", days };
  if (days === 1) return { key: "tomorrow", days };
  if (days === -1) return { key: "yesterday", days };
  if (days < -1) return { key: "overdue", days };
  return { key: "future", days };
}

/** Should this unfinished task's title be rendered in the urgent red? */
export function isTaskUrgent(
  task: ParsedTask,
  mode: UrgentMode,
  days: number,
  now: number,
): boolean {
  if (mode === "off" || days <= 0) return false;
  if (task.status === "done" || task.status === "cancelled") return false;

  if (mode === "due" || mode === "both") {
    if (task.dueDate) {
      const [year, month, day] = task.dueDate.split("-").map(Number);
      const due = new Date(year, month - 1, day).getTime();
      if (!Number.isNaN(due) && relativeDay(due, now).days <= days) {
        return true;
      }
    }
  }

  if (mode === "updated" || mode === "both") {
    if (
      task.updatedAt !== null &&
      now - task.updatedAt <= days * 86_400_000
    ) {
      return true;
    }
  }
  return false;
}

export function formatRelativeUpdateShort(
  timestamp: number,
  now: number,
): string {
  return formatRelativeUpdate(timestamp, now).replace(/\s*更新$/u, "");
}

export function formatRelativeUpdate(timestamp: number, now: number): string {
  const diff = now - timestamp;
  const minute = 60_000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return "刚刚更新";
  if (diff < hour) return `${Math.floor(diff / minute)} 分钟前更新`;
  if (diff < day) return `${Math.floor(diff / hour)} 小时前更新`;
  if (diff < 7 * day) return `${Math.floor(diff / day)} 天前更新`;
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}-${String(date.getDate()).padStart(2, "0")} 更新`;
}

export function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export function formatDay(timestamp: number): string {
  const date = new Date(timestamp);
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}
