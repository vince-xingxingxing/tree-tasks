import type { MarkerConfig, StampConfig, TaskStatus } from "./types";
import {
  TASK_LINE_RE,
  findStamp,
  markerForStatus,
} from "./parser";
import { pad2 } from "./utils";

/** Prefix-only matcher that lets us replace the character inside `[...]`. */
const TASK_PREFIX_RE = /^([ \t]*)([-*+]|\d+[.)])([ \t]+)\[([^\]]{1,3})\]/u;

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

/**
 * Apply {@link rewriteTaskLine} to one line of a file, preserving the file's
 * newline style. Returns null when the expected source line no longer matches
 * (the note changed underneath us).
 */
export function rewriteFileContent(
  content: string,
  lineIndex: number,
  expectedRaw: string,
  status: TaskStatus,
  settings: WriteSettings,
  now: Date = new Date(),
): string | null {
  const newline = content.includes("\r\n") ? "\r\n" : "\n";
  const lines = content.split(/\r?\n/u);
  if (lineIndex < 0 || lineIndex >= lines.length) return null;
  if (lines[lineIndex] !== expectedRaw) return null;
  const nextLine = rewriteTaskLine(lines[lineIndex], status, settings, now);
  if (nextLine === null) return null;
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
