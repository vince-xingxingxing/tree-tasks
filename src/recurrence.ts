/**
 * Recurring task rules: parsing `🔁 every 2 weeks` and shifting the dates of
 * the next occurrence. Kept free of Obsidian imports so it stays testable.
 */
import type { Recurrence, RecurrenceUnit } from "./types";
import { pad2 } from "./utils";

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  tues: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  thur: 4,
  thurs: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
};

const UNIT_WORDS: Record<string, RecurrenceUnit> = {
  day: "day",
  days: "day",
  week: "week",
  weeks: "week",
  month: "month",
  months: "month",
  year: "year",
  years: "year",
};

const CN_UNITS: Record<string, RecurrenceUnit> = {
  天: "day",
  日: "day",
  周: "week",
  星期: "week",
  月: "month",
  年: "year",
};

const WEEKDAY_NAMES =
  "sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat";

const RULE_RE = new RegExp(
  String.raw`^(?:every\s+(?:(\d{1,2})\s+)?(days?|weeks?|months?|years?|${WEEKDAY_NAMES})|每\s*(\d{1,2})?\s*(天|日|周|星期|月|年))`,
  "iu",
);

const EMOJI = "🔁";

/**
 * Find a recurrence rule inside a task body.
 *
 * Accepted forms (case-insensitive, optional variation selector after 🔁):
 *   🔁 every day · 🔁 every 3 days · 🔁 every week · 🔁 every 2 months
 *   🔁 every monday · 🔁 每天 · 🔁 每 2 周
 */
export function findRecurrence(
  body: string,
): { recurrence: Recurrence; index: number; length: number } | null {
  const emojiAt = body.indexOf(EMOJI);
  if (emojiAt < 0) return null;
  const afterEmoji = body
    .slice(emojiAt + EMOJI.length)
    .replace(/^\uFE0F/u, "")
    .replace(/^[ \t]+/u, "");
  const match = RULE_RE.exec(afterEmoji);
  if (!match) return null;

  const englishWeekday = match[2]?.toLowerCase();
  const weekday =
    englishWeekday && englishWeekday in WEEKDAYS
      ? WEEKDAYS[englishWeekday]
      : undefined;
  const unitWord = englishWeekday ? UNIT_WORDS[englishWeekday] : undefined;
  const cnUnit = match[4] ? CN_UNITS[match[4]] : undefined;
  const unit = unitWord ?? cnUnit;
  if (!unit && weekday === undefined) return null;

  const rawInterval = Number(match[1] ?? match[3] ?? "1");
  const interval =
    Number.isFinite(rawInterval) && rawInterval > 0
      ? Math.min(99, Math.round(rawInterval))
      : 1;

  const label = match[0].trim();
  const ruleEnd = body.indexOf(match[0], emojiAt) + match[0].length;
  return {
    recurrence: { interval, unit: unit ?? "week", weekday, label },
    index: emojiAt,
    length: ruleEnd - emojiAt,
  };
}

function formatDay(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(day)}`;
}

function addMonths(
  year: number,
  month: number,
  day: number,
  months: number,
): string {
  const target = month - 1 + months;
  const targetYear = year + Math.floor(target / 12);
  const targetMonth = ((target % 12) + 12) % 12;
  const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  return formatDay(targetYear, targetMonth + 1, Math.min(day, lastDay));
}

/** Shift one `YYYY-MM-DD` date by the rule. Returns null for bad input. */
export function shiftDate(iso: string, recurrence: Recurrence): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(iso);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  if (recurrence.weekday !== undefined) {
    const current = new Date(year, month - 1, day);
    const delta = (recurrence.weekday - current.getDay() + 7) % 7;
    const step = delta === 0 ? 7 : delta;
    current.setDate(current.getDate() + step);
    return formatDay(
      current.getFullYear(),
      current.getMonth() + 1,
      current.getDate(),
    );
  }

  switch (recurrence.unit) {
    case "day":
      return addDays(year, month, day, recurrence.interval);
    case "week":
      return addDays(year, month, day, recurrence.interval * 7);
    case "month":
      return addMonths(year, month, day, recurrence.interval);
    case "year":
      return addMonths(year, month, day, recurrence.interval * 12);
  }
}

function addDays(
  year: number,
  month: number,
  day: number,
  days: number,
): string {
  const date = new Date(year, month - 1, day);
  date.setDate(date.getDate() + days);
  return formatDay(date.getFullYear(), date.getMonth() + 1, date.getDate());
}

/** Human-readable label for the chip in the task row. */
export function recurrenceLabel(recurrence: Recurrence): string {
  if (recurrence.label) return recurrence.label;
  const unitLabels: Record<RecurrenceUnit, string> = {
    day: "day",
    week: "week",
    month: "month",
    year: "year",
  };
  return `every ${recurrence.interval === 1 ? "" : `${recurrence.interval} `}${unitLabels[recurrence.unit]}`;
}
