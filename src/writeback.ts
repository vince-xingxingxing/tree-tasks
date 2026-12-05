import type { MarkerConfig, StampConfig, TaskStatus } from "./types";
import {
  TASK_LINE_RE,
  findStamp,
  markerForStatus,
} from "./parser";
import { findRecurrence, shiftDate } from "./recurrence";
import { pad2 } from "./utils";

/** Prefix-only matcher that lets us replace the character inside `[...]`. */
const TASK_PREFIX_RE = /^([ \t]*)([-*+]|\d+[.)])([ \t]+)\[([^\]]{1,3})\]/u;

const COMPLETION_EMOJI_RE = /(?:✅|❌)\uFE0F?\s*\d{4}[-/]\d{2}[-/]\d{2}/gu;
const COMPLETION_LABEL_RE =
  /(?:done|cancelled|完成|取消)\s*[:：]\s*\d{4}[-/]\d{2}[-/]\d{2}/giu;
const PLAN_EMOJI_RE = /(📅|⏳|🛫)\uFE0F?\s*(\d{4}[-/]\d{2}[-/]\d{2})/gu;
const PLAN_LABEL_RE =
  /(due|scheduled|start|截止|计划|开始)\s*[:：]\s*(\d{4}[-/]\d{2}[-/]\d{2})/giu;

export interface WriteSettings {
  markers: MarkerConfig;
  stamp: StampConfig;
}

export function formatStamp(date: Date, format: string): string {
  const year = String(date.getFullYear());
  const month = pad2(date.getMonth() + 1);
  const day = pad2(date.getDate());
  const hours = pad2(date.getHours());
  const minutes = pad2(date.getMinutes());
  return format
    .replace(/YYYY/gu, year)
    .replace(/MM/gu, month)
    .replace(/DD/gu, day)
    .replace(/HH/gu, hours)
    .replace(/mm/gu, minutes);
}

function removeStamp(text: string, index: number, length: number): string {
  const before = text.slice(0, index).replace(/\s+$/u, "");
  const after = text.slice(index + length).replace(/^\s+/u, "");
  return `${before}${before && after ? " " : ""}${after}`.trim();
}

/**
 * Rewrite one task line: swap the status marker and (optionally) put a fresh
 * update stamp at the very end, keeping any `^block-id` at the end.
 *
 * Returns null when the line is not a task.
 */
export function rewriteTaskLine(
  raw: string,
  status: TaskStatus,
  settings: WriteSettings,
  now: Date = new Date(),
): string | null {
  if (!TASK_LINE_RE.test(raw)) return null;
  const prefix = TASK_PREFIX_RE.exec(raw);
  if (!prefix) return null;

  const markerStart = prefix[0].length - prefix[4].length - 1;
  const markerEnd = markerStart + prefix[4].length;
  const newMarker = markerForStatus(status, settings.markers);
  const lineWithMarker =
    raw.slice(0, markerStart) + newMarker + raw.slice(markerEnd);

  if (!settings.stamp.enabled) return lineWithMarker;

  const lead = raw.slice(0, prefix[0].length);
  const newLead =
    lead.slice(0, markerStart) + newMarker + lead.slice(markerEnd);

  let body = raw.slice(prefix[0].length);
  let blockSuffix = "";
  const blockMatch = /\s+\^([A-Za-z0-9-]+)[ \t]*$/u.exec(body);
  if (blockMatch) {
    blockSuffix = ` ^${blockMatch[1]}`;
    body = body.slice(0, blockMatch.index);
  }

  let cleaned = body;
  let stamp = findStamp(cleaned, settings.stamp.prefix);
  while (stamp) {
    cleaned = removeStamp(cleaned, stamp.index, stamp.length);
    stamp = findStamp(cleaned, settings.stamp.prefix);
  }
  cleaned = cleaned.trim();

  const stampText = `${settings.stamp.prefix} ${formatStamp(now, settings.stamp.format)}`;
  const nextBody = cleaned.length > 0 ? `${cleaned} ${stampText}` : stampText;
  return `${newLead} ${nextBody}${blockSuffix}`;
}

function leadingWidth(line: string): number {
  let width = 0;
  for (const char of line) {
    if (char === " ") width += 1;
    else if (char === "\t") width += 4 - (width % 4);
    else break;
  }
  return width;
}

function shiftedOrOriginal(value: string, recurrence: ReturnType<typeof findRecurrence>): string {
  if (!recurrence) return value;
  const shifted = shiftDate(value.replace(/\//gu, "-"), recurrence.recurrence);
  return shifted ?? value;
}

/**
 * Build the next occurrence of a recurring task: same text, unchecked, with
 * its plan dates moved forward, completion dates and block id dropped.
 * Returns null when the line has no usable `🔁` rule.
 */
export function buildNextOccurrenceLine(
  raw: string,
  settings: WriteSettings,
): string | null {
  if (!TASK_LINE_RE.test(raw)) return null;
  const prefix = TASK_PREFIX_RE.exec(raw);
  if (!prefix) return null;

  const rule = findRecurrence(raw.slice(prefix[0].length));
  if (!rule) return null;

  let body = raw.slice(prefix[0].length);
  body = body.replace(/\s+\^[A-Za-z0-9-]+[ \t]*$/u, "");

  let stamp = findStamp(body, settings.stamp.prefix);
  while (stamp) {
    body = removeStamp(body, stamp.index, stamp.length);
    stamp = findStamp(body, settings.stamp.prefix);
  }

  body = body
    .replace(COMPLETION_EMOJI_RE, "")
    .replace(COMPLETION_LABEL_RE, "")
    .replace(/[ \t]{2,}/gu, " ")
    .trim();

  body = body.replace(PLAN_EMOJI_RE, (_match, emoji: string, value: string) => {
    const shifted = shiftedOrOriginal(value, rule);
    return `${emoji} ${shifted}`;
  });
  body = body.replace(
    PLAN_LABEL_RE,
    (_match, label: string, value: string) => {
      const shifted = shiftedOrOriginal(value, rule);
      return `${label}: ${shifted}`;
    },
  );

  const markerStart = prefix[0].length - prefix[4].length - 1;
  const markerEnd = markerStart + prefix[4].length;
  const todoLead =
    prefix[0].slice(0, markerStart) + " " + prefix[0].slice(markerEnd);
  return `${todoLead} ${body}`.trimEnd();
}

/**
 * Apply {@link rewriteTaskLine} to one line of a file, preserving the file's
 * newline style. Returns null when the expected source line no longer matches
 * (the note changed underneath us).
 */
export interface RewriteOptions {
  /** Insert the next occurrence when a recurring task is marked done. */
  spawnNext?: boolean;
}

export function rewriteFileContent(
  content: string,
  lineIndex: number,
  expectedRaw: string,
  status: TaskStatus,
  settings: WriteSettings,
  now: Date = new Date(),
  options: RewriteOptions = {},
): string | null {
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/u);
  if (lineIndex < 0 || lineIndex >= lines.length) return null;
  if (lines[lineIndex] !== expectedRaw) return null;
  const nextLine = rewriteTaskLine(lines[lineIndex], status, settings, now);
  if (nextLine === null) return null;

  if (status === "done" && options.spawnNext) {
    const occurrence = buildNextOccurrenceLine(lines[lineIndex], settings);
    if (occurrence !== null) {
      const baseIndent = leadingWidth(lines[lineIndex]);
      let insertAt = lineIndex + 1;
      for (let index = lineIndex + 1; index < lines.length; index += 1) {
        const line = lines[index];
        if (line.trim() === "") continue;
        if (leadingWidth(line) > baseIndent) insertAt = index + 1;
        else break;
      }
      const nearby = lines.slice(lineIndex + 1, insertAt + 1);
      if (!nearby.includes(occurrence)) lines.splice(insertAt, 0, occurrence);
    }
  }

  lines[lineIndex] = nextLine;
  return lines.join(newline);
}

export function appendStampToText(
  text: string,
  settings: WriteSettings,
  now: Date = new Date(),
): string {
  if (!settings.stamp.enabled) return text;
  const stamp = findStamp(text, settings.stamp.prefix);
  const cleaned = stamp
    ? removeStamp(text, stamp.index, stamp.length)
    : text.trimEnd();
  return `${cleaned} ${settings.stamp.prefix} ${formatStamp(now, settings.stamp.format)}`.trim();
}
