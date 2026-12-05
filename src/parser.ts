import type {
  DateKind,
  HeadingRef,
  MarkerConfig,
  ParsedTask,
  Recurrence,
  TaskDate,
  TaskForestSettings,
  TaskStatus,
  TaskToken,
} from "./types";
import { findRecurrence } from "./recurrence";
import { DEFAULT_MARKERS, escapeRegExp } from "./utils";

/**
 * `- [ ] text`, `* [x] text`, `1. [/] text`.
 * The marker may be one to three characters so `[...]` works.
 */
export const TASK_LINE_RE =
  /^([ \t]*)([-*+]|\d+[.)])([ \t]+)\[([^\]]{1,3})\](?:[ \t]+(.*?))?[ \t]*$/u;

export interface ParseSettings {
  markers: MarkerConfig;
  stampPrefix: string;
  wikilinksAsPeople: boolean;
}

export interface StampMatch {
  index: number;
  length: number;
  /** Full matched text including the prefix. */
  label: string;
  /** Date/time string captured after the prefix. */
  value: string;
}

/** Force the unchecked marker to a plain space and fill in sane defaults. */
export function normaliseMarkers(input?: Partial<MarkerConfig>): MarkerConfig {
  const merged: MarkerConfig = { ...DEFAULT_MARKERS, ...(input ?? {}) };
  const fix = (value: unknown, fallback: string): string => {
    const trimmed = typeof value === "string" ? value.trim() : "";
    return trimmed.length === 0 ? fallback : trimmed.slice(0, 3);
  };
  const result: MarkerConfig = {
    todo: " ",
    inProgress: fix(merged.inProgress, DEFAULT_MARKERS.inProgress),
    done: fix(merged.done, DEFAULT_MARKERS.done),
    cancelled: fix(merged.cancelled, DEFAULT_MARKERS.cancelled),
  };
  // A custom marker must not steal another status's built-in alias, otherwise
  // resolveStatus() could never reach it.
  const builtIn: Record<Exclude<keyof MarkerConfig, "todo">, string[]> = {
    inProgress: ["...", "…", ">"],
    done: ["x", "X", "✓", "✔"],
    cancelled: ["/", "-"],
  };
  const keys = ["inProgress", "done", "cancelled"] as const;
  for (const key of keys) {
    const others = keys.filter((entry) => entry !== key);
    const collides = others.some(
      (other) =>
        result[key] === result[other] ||
        builtIn[other].includes(result[key]),
    );
    if (collides) result[key] = DEFAULT_MARKERS[key];
  }
  return result;
}

export function parseSettingsFrom(settings: TaskForestSettings): ParseSettings {
  return {
    markers: normaliseMarkers(settings.markers),
    stampPrefix: settings.stamp.prefix,
    wikilinksAsPeople: settings.wikilinksAsPeople,
  };
}

/**
 * Map the text inside `[...]` to a status.
 *
 * The user-facing convention is fixed as well as configurable:
 *   [ ] todo · [...] in progress · [/] cancelled · [x] done
 * Aliases keep notes written with common Obsidian task plugins working:
 *   [-] cancelled, [>] in progress, [X]/[✓] done.
 */
export function resolveStatus(
  markerText: string,
  markers: MarkerConfig,
): TaskStatus | null {
  if (markerText === " " || markerText === "") return "todo";
  const lower = markerText.toLowerCase();
  if (lower === "x" || markerText === "✓" || markerText === "✔") return "done";
  if (markerText === "/" || markerText === "-") return "cancelled";
  if (markerText === "..." || markerText === "…" || markerText === ">") {
    return "inProgress";
  }
  if (markerText === markers.inProgress) return "inProgress";
  if (markerText.toLowerCase() === markers.done.toLowerCase()) return "done";
  if (markerText === markers.cancelled) return "cancelled";
  return null;
}

export function markerForStatus(
  status: TaskStatus,
  markers: MarkerConfig,
): string {
  switch (status) {
    case "todo":
      return " ";
    case "inProgress":
      return markers.inProgress;
    case "done":
      return markers.done;
    case "cancelled":
      return markers.cancelled;
  }
}

export function indentWidth(whitespace: string, tabSize = 4): number {
  let width = 0;
  for (const char of whitespace) {
    width += char === "\t" ? tabSize - (width % tabSize) : 1;
  }
  return width;
}

export function findStamp(text: string, prefix: string): StampMatch | null {
  if (!prefix) return null;
  const pattern = new RegExp(
    `${escapeRegExp(prefix)}\\s*(\\d{4}[-/]\\d{2}[-/]\\d{2}(?:[ T]\\d{2}:\\d{2}(?::\\d{2})?)?)`,
    "gu",
  );
  let last: RegExpExecArray | null = null;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text)) !== null) {
    last = match;
    if (match.index === pattern.lastIndex) pattern.lastIndex += 1;
  }
  if (!last) return null;
  return {
    index: last.index,
    length: last[0].length,
    label: last[0].trim(),
    value: last[1],
  };
}

export function parseStampValue(value: string): number | null {
  const match =
    /^(\d{4})[-/](\d{2})[-/](\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(value);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = match[4] ? Number(match[4]) : 0;
  const minute = match[5] ? Number(match[5]) : 0;
  const second = match[6] ? Number(match[6]) : 0;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const timestamp = new Date(
    year,
    month - 1,
    day,
    hour,
    minute,
    second,
  ).getTime();
  return Number.isNaN(timestamp) ? null : timestamp;
}

function removeMatch(
  text: string,
  index: number,
  length: number,
): string {
  const before = text.slice(0, index).replace(/\s+$/u, "");
  const after = text.slice(index + length).replace(/^\s+/u, "");
  return `${before}${before && after ? " " : ""}${after}`.trim();
}

const TOKEN_PATTERN = [
  String.raw`\[\[([^\]|#\n]+)(?:#[^\]|\n]*)?(?:\|([^\]\n]+))?\]\]`,
  String.raw`(📅|⏳|🛫|✅|❌)\uFE0F?\s*(\d{4}[-/]\d{2}[-/]\d{2})`,
  String.raw`(due|scheduled|start|done|cancelled|截止|计划|开始|完成|取消)\s*[:：]\s*(\d{4}[-/]\d{2}[-/]\d{2})`,
  String.raw`(\d{4}[-/]\d{2}[-/]\d{2})`,
  String.raw`(^|[\s(（\[【,，。;；:：])(@[\p{L}\p{N}_-]{1,40}|#[\p{L}\p{N}_/-]{1,60})`,
].join("|");

const TOKEN_RE = new RegExp(TOKEN_PATTERN, "giu");

const EMOJI_DATE_KIND: Record<string, DateKind> = {
  "📅": "due",
  "⏳": "scheduled",
  "🛫": "start",
  "✅": "done",
  "❌": "cancelled",
};

const LABEL_DATE_KIND: Record<string, DateKind> = {
  due: "due",
  scheduled: "scheduled",
  start: "start",
  done: "done",
  cancelled: "cancelled",
  截止: "due",
  计划: "scheduled",
  开始: "start",
  完成: "done",
  取消: "cancelled",
};

function normaliseDateValue(value: string): string {
  return value.replace(/\//g, "-");
}

function tokenize(body: string, asPeople: boolean): TaskToken[] {
  const tokens: TaskToken[] = [];
  let cursor = 0;
  TOKEN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = TOKEN_RE.exec(body)) !== null) {
    const isWikilink = match[1] !== undefined;
    const isEmojiDate = match[3] !== undefined;
    const isLabelDate = match[5] !== undefined;
    const isPlainDate = match[7] !== undefined;
    const isMention = match[9] !== undefined;

    let start = match.index;
    if (isMention) start += (match[8] ?? "").length;
    if (start > cursor) {
      tokens.push({ kind: "text", text: body.slice(cursor, start) });
    }

    if (isWikilink) {
      const target = match[1].trim();
      const alias = match[2]?.trim();
      tokens.push(
        asPeople
          ? { kind: "person", text: alias ?? target, value: target, alias }
          : { kind: "wikilink", text: alias ?? target, value: target, alias },
      );
    } else if (isEmojiDate) {
      const emoji = match[3];
      const value = normaliseDateValue(match[4]);
      tokens.push({
        kind: "date",
        text: value,
        value,
        dateKind: EMOJI_DATE_KIND[emoji] ?? "plain",
      });
    } else if (isLabelDate) {
      const label = match[5].toLowerCase();
      const value = normaliseDateValue(match[6]);
      tokens.push({
        kind: "date",
        text: value,
        value,
        dateKind: LABEL_DATE_KIND[label] ?? "plain",
      });
    } else if (isPlainDate) {
      const value = normaliseDateValue(match[7]);
      tokens.push({ kind: "date", text: value, value, dateKind: "plain" });
    } else if (isMention) {
      const raw = match[9];
      if (raw.startsWith("@")) {
        tokens.push({ kind: "person", text: raw.slice(1), value: raw.slice(1) });
      } else {
        const tag = raw.slice(1);
        if (/^\d+$/.test(tag)) {
          tokens.push({ kind: "text", text: raw });
        } else {
          tokens.push({ kind: "tag", text: tag, value: tag });
        }
      }
    }

    cursor = match.index + match[0].length;
    if (match.index === TOKEN_RE.lastIndex) TOKEN_RE.lastIndex += 1;
  }
  if (cursor < body.length) {
    tokens.push({ kind: "text", text: body.slice(cursor) });
  }
  return trimTokenEdges(tokens);
}

function trimTokenEdges(tokens: TaskToken[]): TaskToken[] {
  const result = tokens.map((token) => ({ ...token }));
  const first = result[0];
  if (first?.kind === "text") first.text = first.text.replace(/^\s+/u, "");
  const last = result[result.length - 1];
  if (last?.kind === "text") last.text = last.text.replace(/\s+$/u, "");
  return result.filter((token) => token.kind !== "text" || token.text.length > 0);
}

export interface ParsedLine {
  indent: number;
  marker: string;
  markerText: string;
  status: TaskStatus;
  /** Body after the stamp and block id were removed. */
  text: string;
  tokens: TaskToken[];
  tags: string[];
  people: string[];
  dates: TaskDate[];
  dueDate: string | null;
  updatedAt: number | null;
  updatedLabel: string | null;
  blockId: string | null;
  recurrence: Recurrence | null;
}

export function parseTaskLine(raw: string, settings: ParseSettings): ParsedLine | null {
  const match = TASK_LINE_RE.exec(raw);
  if (!match) return null;
  const markerText = match[4];
  const status = resolveStatus(markerText, settings.markers);
  if (!status) return null;

  let body = match[5] ?? "";
  let blockId: string | null = null;
  const blockMatch = /\s+\^([A-Za-z0-9-]+)[ \t]*$/u.exec(body);
  if (blockMatch) {
    blockId = blockMatch[1];
    body = body.slice(0, blockMatch.index).trimEnd();
  }

  let updatedAt: number | null = null;
  let updatedLabel: string | null = null;
  const stamp = findStamp(body, settings.stampPrefix);
  if (stamp) {
    updatedAt = parseStampValue(stamp.value);
    updatedLabel = stamp.value;
    body = removeMatch(body, stamp.index, stamp.length);
  }

  body = body.trim();
  const recurrenceMatch = findRecurrence(body);
  const recurrence = recurrenceMatch?.recurrence ?? null;
  if (recurrenceMatch) {
    body = removeMatch(body, recurrenceMatch.index, recurrenceMatch.length);
  }

  const tokens = tokenize(body, settings.wikilinksAsPeople);
  const tags: string[] = [];
  const people: string[] = [];
  const dates: TaskDate[] = [];

  for (const token of tokens) {
    if (token.kind === "tag" && token.value) {
      if (!tags.some((tag) => tag.toLowerCase() === token.value!.toLowerCase())) {
        tags.push(token.value);
      }
    } else if (token.kind === "person" && token.value) {
      if (
        !people.some(
          (person) => person.toLowerCase() === token.value!.toLowerCase(),
        )
      ) {
        people.push(token.value);
      }
    } else if (token.kind === "date" && token.value) {
      dates.push({
        kind: token.dateKind ?? "plain",
        value: token.value,
        timestamp:
          parseStampValue(token.value) ??
          new Date(`${token.value}T00:00:00`).getTime(),
        raw: token.value,
      });
    }
  }

  const due = dates.find((date) => date.kind === "due");

  return {
    indent: indentWidth(match[1]),
    marker: match[2],
    markerText,
    status,
    text: body,
    tokens,
    tags,
    people,
    dates,
    dueDate: due?.value ?? null,
    updatedAt,
    updatedLabel,
    blockId,
    recurrence,
  };
}

const HEADING_RE = /^(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/u;
const FENCE_RE = /^[ \t]*(`{3,}|~{3,})/u;

export function parseContent(
  filePath: string,
  content: string,
  settings: ParseSettings,
): ParsedTask[] {
  const lines = content.replace(/^\uFEFF/u, "").split(/\r?\n/u);
  const tasks: ParsedTask[] = [];
  const headingStack: HeadingRef[] = [];
  let headingSeq = 0;
  let fence: string | null = null;
  let inFrontmatter = lines[0]?.trim() === "---";

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];

    if (inFrontmatter) {
      if (index > 0 && line.trim() === "---") inFrontmatter = false;
      continue;
    }

    if (fence) {
      const close = FENCE_RE.exec(line);
      if (
        close &&
        close[1][0] === fence[0] &&
        close[1].length >= fence.length
      ) {
        fence = null;
      }
      continue;
    }

    const fenceOpen = FENCE_RE.exec(line);
    if (fenceOpen) {
      fence = fenceOpen[1];
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1].length;
      const text = heading[2].trim();
      while (
        headingStack.length > 0 &&
        headingStack[headingStack.length - 1].level >= level
      ) {
        headingStack.pop();
      }
      headingStack.push({
        level,
        text,
        id: `${filePath}#${headingSeq}`,
      });
      headingSeq += 1;
      continue;
    }

    const parsed = parseTaskLine(line, settings);
    if (!parsed) continue;
    tasks.push({
      id: `${filePath}:${index}`,
      filePath,
      line: index,
      raw: line,
      indent: parsed.indent,
      marker: parsed.marker,
      markerText: parsed.markerText,
      status: parsed.status,
      text: parsed.text,
      tokens: parsed.tokens,
      tags: parsed.tags,
      people: parsed.people,
      dates: parsed.dates,
      dueDate: parsed.dueDate,
      updatedAt: parsed.updatedAt,
      updatedLabel: parsed.updatedLabel,
      blockId: parsed.blockId,
      recurrence: parsed.recurrence,
      headings: headingStack.map((headingRef) => ({ ...headingRef })),
      children: [],
      parent: null,
      hasChildren: false,
    });
  }

  nestTasks(tasks);
  return tasks;
}

/**
 * Turn the flat task list into an indentation based hierarchy.
 * Tasks are grouped by their heading scope first so a new heading resets
 * the indentation stack.
 */
export function nestTasks(tasks: ParsedTask[]): void {
  const scopes = new Map<string, ParsedTask[]>();
  for (const task of tasks) {
    task.children = [];
    task.parent = null;
    task.hasChildren = false;
    const key = task.headings.map((heading) => heading.id).join("/");
    const list = scopes.get(key);
    if (list) list.push(task);
    else scopes.set(key, [task]);
  }

  for (const list of scopes.values()) {
    const stack: ParsedTask[] = [];
    for (const task of list) {
      while (stack.length > 0 && stack[stack.length - 1].indent >= task.indent) {
        stack.pop();
      }
      const parent = stack[stack.length - 1] ?? null;
      task.parent = parent;
      if (parent) {
        parent.children.push(task);
        parent.hasChildren = true;
      }
      stack.push(task);
    }
  }
}

/** Convenience helper used by tests and the write-back module. */
export function isTaskLine(raw: string, settings: ParseSettings): boolean {
  return parseTaskLine(raw, settings) !== null;
}
