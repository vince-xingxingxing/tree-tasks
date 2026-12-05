import { setIcon } from "obsidian";
import type {
  ParsedTask,
  Recurrence,
  TaskDate,
  TaskStatus,
  TreeNode,
  UrgentMode,
} from "../types";
import { recurrenceLabel } from "../recurrence";
import {
  STATUS_LABELS,
  formatRelativeUpdateShort,
  hueFor,
  isTaskUrgent,
  pad2,
  relativeDay,
} from "../utils";
import { el, text } from "./dom";

export interface TreeCallbacks {
  onCycleStatus(task: ParsedTask): void;
  onToggleCollapse(key: string): void;
  onOpenTask(task: ParsedTask): void;
  onOpenFile(path: string): void;
  onTag(tag: string): void;
  onPerson(person: string): void;
  onWikilink(target: string, sourcePath: string): void;
  onMenu(task: ParsedTask, event: MouseEvent): void;
}

export interface TreeOptions {
  collapsed: Set<string>;
  now: number;
  showUpdated: boolean;
  urgentMode: UrgentMode;
  urgentDays: number;
  /** Show the full path under file nodes (file grouping). */
  showFilePaths: boolean;
}

const DATE_META: Record<
  TaskDate["kind"],
  { icon: string; label: string }
> = {
  due: { icon: "calendar", label: "截止" },
  scheduled: { icon: "clock", label: "计划" },
  start: { icon: "play", label: "开始" },
  done: { icon: "check", label: "完成" },
  cancelled: { icon: "x", label: "取消" },
  plain: { icon: "calendar", label: "日期" },
};

const STATUS_CLASS: Record<TaskStatus, string> = {
  todo: "todo",
  inProgress: "progress",
  done: "done",
  cancelled: "cancelled",
};

function initialOf(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toUpperCase() : "?";
}

function parseIsoDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
  if (!match) return null;
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

function shortDate(value: string, now: number): string {
  const date = parseIsoDate(value);
  if (!date) return value;
  const current = new Date(now);
  if (date.getFullYear() !== current.getFullYear()) {
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()}`;
  }
  return `${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function icon(parent: HTMLElement, name: string, cls = ""): HTMLElement {
  const span = el("span", `tf-icon ${cls}`.trim(), parent);
  setIcon(span, name);
  return span;
}

function renderDate(
  parent: HTMLElement,
  date: TaskDate,
  now: number,
  status: TaskStatus,
): void {
  const meta = DATE_META[date.kind];
  const chip = el("span", `tf-chip tf-date tf-date--${date.kind}`, parent);
  icon(chip, meta.icon, "tf-chip-icon");
  let label = shortDate(date.value, now);
  const actionable = status !== "done" && status !== "cancelled";
  if (date.kind === "due" && actionable) {
    const relative = relativeDay(date.timestamp, now);
    if (relative.days === 0) {
      label = "今天";
      chip.classList.add("is-today");
    } else if (relative.days === 1) {
      label = "明天";
    } else if (relative.days === -1) {
      label = "昨天";
      chip.classList.add("is-overdue");
    } else if (relative.days < -1) {
      label = `逾期 ${-relative.days} 天`;
      chip.classList.add("is-overdue");
    }
  }
  text(chip, label);
  chip.title = `${meta.label} ${date.value}`;
}

function renderWikilink(
  parent: HTMLElement,
  label: string,
  target: string,
  sourcePath: string,
  callbacks: TreeCallbacks,
): void {
  const button = el("button", "tf-chip tf-link", parent);
  button.type = "button";
  icon(button, "link", "tf-chip-icon");
  text(button, label);
  button.title = `打开 [[${target}]]`;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    callbacks.onWikilink(target, sourcePath);
  });
}

function renderPersonChip(
  parent: HTMLElement,
  person: string,
  callbacks: TreeCallbacks,
): void {
  const button = el("button", "tf-chip tf-person", parent);
  button.type = "button";
  button.style.setProperty("--tf-hue", String(hueFor(person)));
  const avatar = el("span", "tf-avatar tf-avatar--inline", button);
  text(avatar, initialOf(person));
  text(button, person);
  button.title = `筛选人物 @${person}`;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    callbacks.onPerson(person);
  });
}

function renderTag(
  parent: HTMLElement,
  tag: string,
  callbacks: TreeCallbacks,
): void {
  const button = el("button", "tf-chip tf-tag", parent);
  button.type = "button";
  button.style.setProperty("--tf-hue", String(hueFor(tag)));
  text(button, `#${tag}`);
  button.title = `筛选标签 #${tag}`;
  button.addEventListener("click", (event) => {
    event.stopPropagation();
    callbacks.onTag(tag);
  });
}

function renderTokens(
  parent: HTMLElement,
  task: ParsedTask,
  callbacks: TreeCallbacks,
  now: number,
): void {
  if (task.tokens.length === 0 && !task.recurrence) {
    const empty = el("span", "tf-empty-task", parent);
    text(empty, "（空任务）");
    return;
  }
  for (const token of task.tokens) {
    switch (token.kind) {
      case "text":
        text(parent, token.text);
        break;
      case "tag":
        if (token.value) renderTag(parent, token.value, callbacks);
        break;
      case "person":
        if (token.value) renderPersonChip(parent, token.value, callbacks);
        break;
      case "wikilink":
        if (token.value) {
          renderWikilink(
            parent,
            token.text,
            token.value,
            task.filePath,
            callbacks,
          );
        }
        break;
      case "date": {
        const date = task.dates.find(
          (entry) =>
            entry.value === token.value && entry.kind === token.dateKind,
        ) ?? {
          kind: token.dateKind ?? "plain",
          value: token.value ?? token.text,
          timestamp:
            parseIsoDate(token.value ?? "")?.getTime() ?? now,
          raw: token.text,
        };
        renderDate(parent, date, now, task.status);
        break;
      }
    }
  }
  if (task.recurrence) renderRecurrence(parent, task.recurrence);
}

function renderRecurrence(parent: HTMLElement, recurrence: Recurrence): void {
  const chip = el("span", "tf-chip tf-chip--repeat", parent);
  chip.title = `重复：${recurrenceLabel(recurrence)}`;
  const iconEl = el("span", "tf-chip-icon", chip);
  setIcon(iconEl, "repeat");
  text(chip, recurrenceLabel(recurrence));
}

function renderCaret(
  parent: HTMLElement,
  expanded: boolean,
  hasChildren: boolean,
): void {
  const caret = el("button", "tf-caret", parent);
  caret.type = "button";
  if (!hasChildren) {
    caret.classList.add("is-empty");
    caret.setAttribute("aria-hidden", "true");
    caret.tabIndex = -1;
    return;
  }
  setIcon(caret, expanded ? "chevron-down" : "chevron-right");
  caret.setAttribute("aria-expanded", String(expanded));
  caret.setAttribute("aria-label", expanded ? "收起" : "展开");
}

function renderNodeStat(parent: HTMLElement, node: TreeNode): void {
  const stat = el("span", "tf-node-stat", parent);
  const pending = node.counts.todo + node.counts.inProgress;
  stat.title = `${node.counts.done} 已完成 · ${pending} 未完成 · 共 ${node.counts.total}`;
  if (pending > 0 && node.counts.total > 0) {
    const pendingEl = el("span", "tf-node-pending", stat);
    text(pendingEl, String(pending));
    el("span", "tf-node-sep", stat).textContent = "/";
  }
  const total = el("span", "tf-node-total", stat);
  text(total, String(node.counts.total));
}

function renderGroupIcon(
  parent: HTMLElement,
  node: TreeNode,
  expanded: boolean,
): void {
  switch (node.kind) {
    case "folder": {
      icon(parent, expanded ? "folder-open" : "folder", "tf-node-icon");
      break;
    }
    case "file": {
      icon(parent, "file-text", "tf-node-icon");
      break;
    }
    case "heading": {
      icon(parent, "hash", "tf-node-icon tf-node-icon--muted");
      break;
    }
    case "person": {
      const avatar = el("span", "tf-avatar", parent);
      avatar.style.setProperty("--tf-hue", String(hueFor(node.label)));
      text(avatar, initialOf(node.label));
      break;
    }
    case "tag": {
      const tagIcon = el("span", "tf-node-icon tf-node-icon--tag", parent);
      tagIcon.style.setProperty("--tf-hue", String(hueFor(node.label)));
      setIcon(tagIcon, "tag");
      break;
    }
    case "status": {
      const dot = el(
        "span",
        `tf-status-dot tf-status-dot--${node.groupValue ?? "todo"}`,
        parent,
      );
      void dot;
      break;
    }
    default: {
      icon(parent, "inbox", "tf-node-icon tf-node-icon--muted");
      break;
    }
  }
}

function renderFolderPath(parent: HTMLElement, label: string): void {
  const parts = label.split(" / ");
  parts.forEach((part, index) => {
    if (index > 0) {
      const separator = el("span", "tf-path-sep", parent);
      text(separator, "/");
    }
    const segment = el(
      "span",
      index === parts.length - 1
        ? "tf-path-seg"
        : "tf-path-seg tf-path-seg--parent",
      parent,
    );
    text(segment, part);
  });
}

function renderGroupRow(
  wrapper: HTMLElement,
  node: TreeNode,
  callbacks: TreeCallbacks,
  options: TreeOptions,
  expanded: boolean,
): void {
  const row = el(
    "div",
    `tf-group-row${node.kind === "folder" ? " tf-folder-path-row" : ""}`,
    wrapper,
  );
  row.dataset.nodeKey = node.key;
  row.tabIndex = 0;
  renderCaret(row, expanded, node.children.length > 0);
  renderGroupIcon(row, node, expanded);

  const main = el("div", "tf-node-main", row);
  const title = el("div", "tf-node-title", main);
  if (node.kind === "tag") text(title, `#${node.label}`);
  else if (node.kind === "status") {
    text(title, STATUS_LABELS[(node.groupValue as TaskStatus) ?? "todo"] ?? node.label);
  } else if (
    (node.kind === "folder" ||
      node.kind === "file" ||
      node.kind === "heading") &&
    node.label.includes(" / ")
  ) {
    title.classList.add("tf-path-title");
    renderFolderPath(title, node.label);
  } else text(title, node.label);
  title.title = node.label;

  if (
    options.showFilePaths &&
    node.kind === "file" &&
    node.sublabel !== undefined &&
    !node.label.includes(" / ")
  ) {
    const sub = el("div", "tf-node-sub", main);
    text(sub, node.sublabel);
  } else if (node.sublabel) {
    row.title = node.sublabel;
  }

  renderNodeStat(row, node);

  if (node.filePath) {
    const open = el("button", "tf-row-action", row);
    open.type = "button";
    open.title = "打开文件";
    open.setAttribute("aria-label", "打开文件");
    setIcon(open, "external-link");
    open.addEventListener("click", (event) => {
      event.stopPropagation();
      callbacks.onOpenFile(node.filePath!);
    });
  }

  const toggle = (event: Event): void => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button.tf-row-action")) return;
    if (node.children.length > 0) callbacks.onToggleCollapse(node.key);
  };
  row.addEventListener("click", toggle);
  if (node.filePath) {
    row.addEventListener("dblclick", () => {
      callbacks.onOpenFile(node.filePath!);
    });
  }
  row.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      toggle(event);
    }
  });
}

function renderTaskRow(
  wrapper: HTMLElement,
  node: TreeNode,
  callbacks: TreeCallbacks,
  options: TreeOptions,
): void {
  const task = node.task;
  if (!task) return;
  const row = el(
    "div",
    `tf-task-row tf-status-${STATUS_CLASS[task.status]}`,
    wrapper,
  );
  row.dataset.taskId = task.id;
  row.tabIndex = 0;

  if (
    task.dueDate &&
    task.status !== "done" &&
    task.status !== "cancelled"
  ) {
    const due = parseIsoDate(task.dueDate);
    if (due) {
      const relative = relativeDay(due.getTime(), options.now);
      if (relative.days < 0) row.classList.add("is-overdue");
      else if (relative.days === 0) row.classList.add("is-due-today");
    }
  }

  if (
    isTaskUrgent(task, options.urgentMode, options.urgentDays, options.now)
  ) {
    row.classList.add("is-urgent");
  }

  const expanded = !options.collapsed.has(node.key);
  renderCaret(row, expanded, node.children.length > 0);

  const line = el("div", "tf-task-line", row);

  const check = el("button", "tf-check", line);
  check.type = "button";
  check.classList.add(`is-${STATUS_CLASS[task.status]}`);
  const nextStatusLabel: Record<TaskStatus, string> = {
    todo: "标记为进行中",
    inProgress: "标记为完成",
    done: "标记为取消",
    cancelled: "重置为待办",
  };
  const checkLabel = nextStatusLabel[task.status];
  check.title = checkLabel;
  check.setAttribute("aria-label", checkLabel);
  if (task.status === "done") setIcon(check, "check");
  else if (task.status === "cancelled") setIcon(check, "x");
  check.addEventListener("click", (event) => {
    event.stopPropagation();
    callbacks.onCycleStatus(task);
  });

  const title = el("div", "tf-task-title", line);
  renderTokens(title, task, callbacks, options.now);
  title.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("button.tf-chip")) return;
    callbacks.onOpenTask(task);
  });

  if (options.showUpdated && task.updatedAt !== null) {
    const side = el("div", "tf-task-side", line);
    const updated = el("span", "tf-task-time", side);
    icon(updated, "clock", "tf-side-icon");
    text(updated, formatRelativeUpdateShort(task.updatedAt, options.now));
    updated.title = `更新于 ${new Date(task.updatedAt).toLocaleString("zh-CN")}`;
  }

  const more = el("button", "tf-row-action tf-task-more", line);
  more.type = "button";
  more.title = "任务操作";
  more.setAttribute("aria-label", "任务操作");
  setIcon(more, "more-horizontal");
  more.addEventListener("click", (event) => {
    event.stopPropagation();
    callbacks.onMenu(task, event);
  });

  const open = (event: KeyboardEvent): void => {
    if (event.key === "Enter") {
      event.preventDefault();
      callbacks.onOpenTask(task);
    } else if (event.key === " ") {
      event.preventDefault();
      callbacks.onCycleStatus(task);
    } else if (event.key.toLowerCase() === "m") {
      event.preventDefault();
      const rect = row.getBoundingClientRect();
      row.dispatchEvent(
        new MouseEvent("contextmenu", {
          bubbles: true,
          clientX: rect.left + 40,
          clientY: rect.top + 20,
        }),
      );
    }
  };
  row.addEventListener("keydown", (event) => {
    if (event.target !== row) return;
    open(event);
  });
  row.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    callbacks.onMenu(task, event);
  });
}

function renderNode(
  parent: HTMLElement,
  node: TreeNode,
  callbacks: TreeCallbacks,
  options: TreeOptions,
): void {
  const wrapper = el(
    "div",
    `tf-node tf-node--${node.kind}`,
    parent,
  );
  wrapper.dataset.nodeKey = node.key;

  const expanded = !options.collapsed.has(node.key);
  if (node.kind === "task") {
    renderTaskRow(wrapper, node, callbacks, options);
  } else {
    renderGroupRow(wrapper, node, callbacks, options, expanded);
  }

  if (expanded && node.children.length > 0) {
    const children = el("div", `tf-children tf-children--${node.kind}`, wrapper);
    for (const child of node.children) {
      renderNode(children, child, callbacks, options);
    }
  }
}

export function renderTree(
  parent: HTMLElement,
  nodes: TreeNode[],
  callbacks: TreeCallbacks,
  options: TreeOptions,
): void {
  const root = el("div", "tf-tree", parent);
  for (const node of nodes) renderNode(root, node, callbacks, options);
}
