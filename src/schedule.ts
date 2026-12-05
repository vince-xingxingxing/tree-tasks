/**
 * Configuration-driven scheduled tasks.
 *
 * A note (the "schedule page") holds a ```task-forest fenced block with a list
 * of definitions. Each definition carries its own `every …` rule, so the whole
 * loop mechanism lives in the note instead of on individual task lines.
 */
import { dump, load } from "js-yaml";
import { findRecurrence, shiftDate } from "./recurrence";
import type { Recurrence } from "./types";

export const SCHEDULE_BLOCK_LANG = "task-forest";

export interface ScheduleDefinition {
  /** Stable id used by the manager UI. */
  id: string;
  title: string;
  /** Rule text, e.g. "every 2 weeks". */
  rule: string;
  /** First occurrence, YYYY-MM-DD. */
  start: string;
  /** Next occurrence that has not been generated yet, YYYY-MM-DD. */
  next: string;
  tags: string[];
  people: string[];
}

export interface ScheduleBlock {
  definitions: ScheduleDefinition[];
  /** Offset of the opening fence. */
  from: number;
  /** Offset just past the closing fence. */
  to: number;
}

const BLOCK_RE = /^```task-forest[ \t]*\r?\n([\s\S]*?)^```[ \t]*$/mu;
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/u;

export function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && ISO_RE.test(value);
}

export function newScheduleId(): string {
  return `s_${Math.random().toString(36).slice(2, 8)}`;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

function normaliseDefinition(value: unknown): ScheduleDefinition | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const title = typeof raw.title === "string" ? raw.title.trim() : "";
  if (!title) return null;
  const rule = typeof raw.rule === "string" ? raw.rule.trim() : "";
  if (!parseRule(rule)) return null;
  const start = isIsoDate(raw.start) ? raw.start : "";
  const next = isIsoDate(raw.next) ? raw.next : start;
  if (!next) return null;
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id.trim() : newScheduleId(),
    title,
    rule,
    start: start || next,
    next,
    tags: asStringArray(raw.tags),
    people: asStringArray(raw.people),
  };
}

/** Parse an `every …` rule string into the shared recurrence shape. */
export function parseRule(rule: string): Recurrence | null {
  const text = rule.trim();
  if (!text) return null;
  return findRecurrence(`🔁 ${text}`)?.recurrence ?? null;
}

/** Find the configuration block without parsing it. */
export function findScheduleBlock(content: string): ScheduleBlock | null {
  const match = BLOCK_RE.exec(content);
  if (!match) return null;
  const body = match[1] ?? "";
  let definitions: ScheduleDefinition[] = [];
  try {
    const data = load(body) as { tasks?: unknown } | null;
    const tasks = data && typeof data === "object" ? data.tasks : null;
    if (Array.isArray(tasks)) {
      definitions = tasks
        .map((entry) => normaliseDefinition(entry))
        .filter((entry): entry is ScheduleDefinition => entry !== null);
    }
  } catch {
    definitions = [];
  }
  return {
    definitions,
    from: match.index,
    to: match.index + match[0].length,
  };
}

export function renderScheduleBlock(definitions: ScheduleDefinition[]): string {
  const body = dump(
    {
      version: 1,
      tasks: definitions.map((definition) => ({
        id: definition.id,
        title: definition.title,
        rule: definition.rule,
        start: definition.start,
        next: definition.next,
        tags: definition.tags,
        people: definition.people,
      })),
    },
    { lineWidth: -1, noRefs: true, quotingType: '"' },
  );
  return `\`\`\`${SCHEDULE_BLOCK_LANG}\n${body}\`\`\``;
}

/** Replace the block when present, otherwise append one at the end. */
export function writeScheduleBlock(
  content: string,
  definitions: ScheduleDefinition[],
): string {
  const block = renderScheduleBlock(definitions);
  const existing = findScheduleBlock(content);
  if (existing) {
    const before = content.slice(0, existing.from);
    const after = content.slice(existing.to);
    return `${before}${block}${after}`;
  }
  const trimmed = content.replace(/\s+$/u, "");
  return `${trimmed}${trimmed ? "\n\n" : ""}${block}\n`;
}

/**
 * Work out what to generate: the first missed occurrence (so late check-ins
 * still show an overdue task) and the next date after today.
 */
export function dueDates(
  definition: ScheduleDefinition,
  todayIso: string,
): { due: string | null; next: string } | null {
  const rule = parseRule(definition.rule);
  if (!rule) return null;
  let cursor = definition.next;
  if (!isIsoDate(cursor)) return null;
  if (cursor > todayIso) return { due: null, next: cursor };

  const due = cursor;
  for (let guard = 0; guard < 1000; guard += 1) {
    if (cursor > todayIso) break;
    const shifted = shiftDate(cursor, rule);
    if (!shifted || shifted <= cursor) break;
    cursor = shifted;
  }
  return { due, next: cursor };
}

export function buildTaskLine(
  definition: ScheduleDefinition,
  due: string,
): string {
  const parts = [`- [ ] ${definition.title}`];
  for (const tag of definition.tags) parts.push(`#${tag}`);
  for (const person of definition.people) parts.push(`@${person}`);
  parts.push(`📅 ${due}`);
  return parts.join(" ");
}

export interface MaterialiseResult {
  content: string;
  generated: string[];
}

/**
 * Advance every due definition and append one task per definition to the end
 * of the note. Returns the original content when nothing is due.
 */
export function materialiseContent(
  content: string,
  todayIso: string,
): MaterialiseResult {
  const block = findScheduleBlock(content);
  if (!block) return { content, generated: [] };

  const generated: string[] = [];
  let changed = false;
  const definitions = block.definitions.map((definition) => {
    const dates = dueDates(definition, todayIso);
    if (!dates?.due) return definition;
    const line = buildTaskLine(definition, dates.due);
    changed = true;
    if (!content.includes(line)) generated.push(line);
    return { ...definition, next: dates.next };
  });

  if (!changed) return { content, generated: [] };

  let next = writeScheduleBlock(content, definitions);
  if (generated.length > 0) {
    const trimmed = next.replace(/\s+$/u, "");
    next = `${trimmed}\n\n${generated.join("\n")}\n`;
  }
  return { content: next, generated };
}
