/**
 * Shared data model for Task Forest.
 *
 * Everything in this file is intentionally free of Obsidian imports so the
 * parser, tree builder and write-back logic stay unit-testable.
 */

export type TaskStatus = "todo" | "inProgress" | "done" | "cancelled";

export interface MarkerConfig {
  todo: string;
  inProgress: string;
  done: string;
  cancelled: string;
}

export interface StampConfig {
  /** Append / refresh a timestamp whenever a task changes state. */
  enabled: boolean;
  /** Text placed right before the date, e.g. "🕒". */
  prefix: string;
  /** moment-style format used when writing, limited to a safe subset. */
  format: string;
  /** Render the update time in the task meta row. */
  showInView: boolean;
}

export type GroupBy = "folder" | "file" | "person" | "tag" | "status";

export type RecurrenceUnit = "day" | "week" | "month" | "year";

/** A `🔁 every …` rule attached to a task line. */
export interface Recurrence {
  /** How many units between occurrences (1–99). */
  interval: number;
  unit: RecurrenceUnit;
  /** 0 = Sunday … 6 = Saturday for "every monday"; undefined for intervals. */
  weekday?: number;
  /** Rule text as written after the emoji, e.g. "every 2 weeks". */
  label: string;
}

export type UrgentMode = "off" | "due" | "updated" | "both";

export interface TaskForestSettings {
  markers: MarkerConfig;
  stamp: StampConfig;
  /** Open the task tree automatically after the workspace is ready. */
  openOnStartup: boolean;
  /** Pin the task tree tab so it behaves like a fixed home tab. */
  pinTab: boolean;
  defaultGroupBy: GroupBy;
  /** Folder paths (vault relative) that are never scanned. */
  excludedFolders: string[];
  /** If non-empty, only these folders (and their children) are scanned. */
  includedFolders: string[];
  /** Hide finished tasks whose update time is older than this. 0 = off. */
  hideArchived: boolean;
  archiveAfterDays: number;
  /** Also hide finished tasks that carry no update timestamp. */
  hideUntimedArchived: boolean;
  /** Treat [[wikilinks]] as people in addition to @mentions. */
  wikilinksAsPeople: boolean;
  /** Start the view scoped to the active note. */
  onlyCurrentFileByDefault: boolean;
  showCompletedByDefault: boolean;
  showCancelledByDefault: boolean;
  /** Unitless line height for task titles (0.8–2.0). */
  lineHeight: number;
  /** What makes a task title red. */
  urgentMode: UrgentMode;
  /** Window in days for the urgent highlight (1–30). */
  urgentDays: number;
  /** Show a tinted background on folder path rows. */
  folderPathShade: boolean;
  /** Hex colour for the folder path shade. */
  folderPathColor: string;
  /** Write the next occurrence when a recurring task is marked done. */
  recurringTasks: boolean;
  /** Vault-relative path of the note that stores scheduled task definitions. */
  scheduleFile: string;
}

export interface HeadingRef {
  level: number;
  text: string;
  /** Stable identity for a heading occurrence inside one file. */
  id: string;
}

export type DateKind =
  | "due"
  | "scheduled"
  | "start"
  | "done"
  | "cancelled"
  | "plain";

export interface TaskDate {
  kind: DateKind;
  /** Normalised ISO day, YYYY-MM-DD. */
  value: string;
  /** Local midnight timestamp, handy for sorting. */
  timestamp: number;
  raw: string;
}

export type TokenKind = "text" | "tag" | "person" | "date" | "wikilink";

export interface TaskToken {
  kind: TokenKind;
  /** Text to render for this token (already stripped of decoration). */
  text: string;
  /** Tag name, person name, link target or normalised date. */
  value?: string;
  dateKind?: DateKind;
  /** For wikilinks: optional display alias. */
  alias?: string;
}

export interface ParsedTask {
  id: string;
  filePath: string;
  /** Zero-based line index inside the file. */
  line: number;
  /** The exact source line, used to guard write-back against stale data. */
  raw: string;
  indent: number;
  /** List bullet such as "-", "*", "1.". */
  marker: string;
  /** Raw text between the square brackets, e.g. " ", "x", "/", "...". */
  markerText: string;
  status: TaskStatus;
  /** Task description with the update stamp and block id removed. */
  text: string;
  tokens: TaskToken[];
  tags: string[];
  people: string[];
  dates: TaskDate[];
  /** First due date found, if any. */
  dueDate: string | null;
  updatedAt: number | null;
  updatedLabel: string | null;
  blockId: string | null;
  /** `🔁 every …` rule, when the line carries one. */
  recurrence: Recurrence | null;
  headings: HeadingRef[];
  children: ParsedTask[];
  parent: ParsedTask | null;
  hasChildren: boolean;
}

export interface StatusCounts {
  todo: number;
  inProgress: number;
  done: number;
  cancelled: number;
  total: number;
}

export type TreeNodeKind =
  | "folder"
  | "file"
  | "heading"
  | "task"
  | "person"
  | "tag"
  | "status"
  | "unassigned";

export interface TreeNode {
  key: string;
  kind: TreeNodeKind;
  label: string;
  /** Secondary text, e.g. a vault-relative file path. */
  sublabel?: string;
  /** File path for file / heading / task nodes. */
  filePath?: string;
  /** First source line, used for ordering nodes in a mixed tree. */
  order?: number;
  task?: ParsedTask;
  children: TreeNode[];
  counts: StatusCounts;
  /** For person / tag group nodes. */
  groupValue?: string;
}

export interface FilterState {
  statuses: TaskStatus[];
  search: string;
  tag: string | null;
  person: string | null;
  filePath: string | null;
  hideArchived: boolean;
  archiveAfterDays: number;
  hideUntimedArchived: boolean;
  /** Epoch ms, injected for deterministic tests. */
  now: number;
}

export interface TreeResult {
  nodes: TreeNode[];
  /** Tasks left after search / scope / archive filters, before status filter. */
  baseTasks: ParsedTask[];
  /** Tasks actually rendered. */
  visibleTasks: ParsedTask[];
  baseCounts: StatusCounts;
  counts: StatusCounts;
}
