import type {
  FilterState,
  GroupBy,
  ParsedTask,
  StatusCounts,
  TaskStatus,
  TreeNode,
} from "./types";
import {
  STATUS_LABELS,
  STATUS_ORDER,
  addToCounts,
  baseName,
  countTaskTree,
  countsFor,
  emptyCounts,
  fileStem,
  mergeCounts,
  normaliseTag,
} from "./utils";

const DAY_MS = 86_400_000;

/** Completion / cancellation time: update stamp first, then ✅/❌ dates. */
export function finishedAt(task: ParsedTask): number | null {
  if (task.updatedAt !== null) return task.updatedAt;
  const wanted = task.status === "cancelled" ? "cancelled" : "done";
  const date = task.dates.find((entry) => entry.kind === wanted);
  return date?.timestamp ?? null;
}

function isArchived(task: ParsedTask, filter: FilterState): boolean {
  if (task.status !== "done" && task.status !== "cancelled") return false;
  if (!filter.hideArchived) return false;
  const finished = finishedAt(task);
  if (finished === null) return filter.hideUntimedArchived;
  if (filter.archiveAfterDays <= 0) return false;
  return filter.now - finished > filter.archiveAfterDays * DAY_MS;
}

function matchesSearch(task: ParsedTask, search: string): boolean {
  if (!search) return true;
  const needle = search.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    task.text,
    task.filePath,
    ...task.tags.map((tag) => `#${tag}`),
    ...task.people.map((person) => `@${person}`),
    ...task.headings.map((heading) => heading.text),
  ]
    .join("\n")
    .toLowerCase();
  return haystack.includes(needle);
}

/** Everything except the status pills (used for their counts). */
export function filterBaseTasks(
  tasks: ParsedTask[],
  filter: FilterState,
): ParsedTask[] {
  const tag = filter.tag ? normaliseTag(filter.tag) : null;
  const person = filter.person?.toLowerCase() ?? null;
  return tasks.filter((task) => {
    if (filter.filePath && task.filePath !== filter.filePath) return false;
    if (
      tag &&
      !task.tags.some((entry) => {
        const value = normaliseTag(entry);
        return value === tag || value.startsWith(`${tag}/`);
      })
    ) {
      return false;
    }
    if (
      person &&
      !task.people.some((entry) => entry.toLowerCase() === person)
    ) {
      return false;
    }
    if (!matchesSearch(task, filter.search)) return false;
    if (isArchived(task, filter)) return false;
    return true;
  });
}

function taskNode(
  task: ParsedTask,
  childMap: Map<string, ParsedTask[]>,
  keyPrefix = "",
): TreeNode {
  const children = (childMap.get(task.id) ?? []).map((child) =>
    taskNode(child, childMap, keyPrefix),
  );
  const counts = emptyCounts();
  addToCounts(counts, task.status);
  for (const child of children) mergeCounts(counts, child.counts);
  return {
    key: `${keyPrefix}task:${task.id}`,
    kind: "task",
    label: task.text.length > 0 ? task.text : "（空任务）",
    filePath: task.filePath,
    order: task.line,
    task,
    children,
    counts,
  };
}

/**
 * Rebuild parent/child links from the *visible* tasks only. If a parent is
 * filtered out, its visible children are promoted to the nearest visible
 * ancestor (or to the heading root) instead of disappearing with the parent.
 */
function nestVisibleTasks(tasks: ParsedTask[]): {
  childMap: Map<string, ParsedTask[]>;
  roots: ParsedTask[];
} {
  const childMap = new Map<string, ParsedTask[]>();
  const roots: ParsedTask[] = [];
  const ordered = [...tasks].sort((a, b) => a.line - b.line);
  const stack: ParsedTask[] = [];
  for (const task of ordered) {
    while (stack.length > 0 && stack[stack.length - 1].indent >= task.indent) {
      stack.pop();
    }
    const parent = stack[stack.length - 1] ?? null;
    if (parent) {
      const list = childMap.get(parent.id);
      if (list) list.push(task);
      else childMap.set(parent.id, [task]);
    } else {
      roots.push(task);
    }
    stack.push(task);
  }
  return { childMap, roots };
}

/**
 * Group views are flat: a subtask appears once under its own person/tag/status
 * instead of being duplicated inside its parent's row.
 */
function flatTaskNode(task: ParsedTask, keyPrefix = ""): TreeNode {
  const counts = emptyCounts();
  addToCounts(counts, task.status);
  return {
    key: `${keyPrefix}task:${task.id}`,
    kind: "task",
    label: task.text.length > 0 ? task.text : "（空任务）",
    filePath: task.filePath,
    order: task.line,
    task,
    children: [],
    counts,
  };
}

function finaliseCounts(node: TreeNode): StatusCounts {
  const counts = emptyCounts();
  for (const child of node.children) mergeCounts(counts, finaliseCounts(child));
  if (node.task) addToCounts(counts, node.task.status);
  node.counts = counts;
  return counts;
}

function sortTree(nodes: TreeNode[]): void {
  nodes.sort((a, b) => {
    if (a.order !== undefined && b.order !== undefined && a.order !== b.order) {
      return a.order - b.order;
    }
    return a.label.localeCompare(b.label, "zh-Hans-CN", { numeric: true });
  });
  for (const node of nodes) sortTree(node.children);
}

/** Build the heading + indentation tree for a single file. */
export function buildFileTree(filePath: string, tasks: ParsedTask[]): TreeNode[] {
  const ordered = [...tasks].sort((a, b) => a.line - b.line);
  const headingNodes = new Map<string, TreeNode>();
  const rootHeadings: TreeNode[] = [];
  const rootTasks: TreeNode[] = [];

  // Nest only within the same heading scope, using visible tasks.
  const byScope = new Map<string, ParsedTask[]>();
  for (const task of ordered) {
    const key = task.headings.map((heading) => heading.id).join("/");
    const list = byScope.get(key);
    if (list) list.push(task);
    else byScope.set(key, [task]);
  }
  const childMaps = new Map<string, Map<string, ParsedTask[]>>();
  const rootSets = new Map<string, Set<string>>();
  for (const [key, list] of byScope) {
    const { childMap, roots } = nestVisibleTasks(list);
    childMaps.set(key, childMap);
    rootSets.set(key, new Set(roots.map((task) => task.id)));
  }

  for (const task of ordered) {
    let parent: TreeNode | null = null;
    for (const heading of task.headings) {
      let node = headingNodes.get(heading.id);
      if (!node) {
        node = {
          key: `heading:${heading.id}`,
          kind: "heading",
          label: heading.text.length > 0 ? heading.text : "（无标题）",
          filePath,
          order: task.line,
          children: [],
          counts: emptyCounts(),
        };
        headingNodes.set(heading.id, node);
        if (parent) parent.children.push(node);
        else rootHeadings.push(node);
      }
      parent = node;
    }

    const scope = task.headings.map((heading) => heading.id).join("/");
    if (rootSets.get(scope)?.has(task.id)) {
      const node = taskNode(task, childMaps.get(scope) ?? new Map<string, ParsedTask[]>());
      if (parent) parent.children.push(node);
      else rootTasks.push(node);
    }
  }

  const rootChildren = [...rootTasks, ...rootHeadings];
  sortTree(rootChildren);
  for (const node of rootChildren) finaliseCounts(node);
  return rootChildren;
}

/**
 * Merge a chain of folder/file/heading nodes that has exactly one child and no
 * sibling tasks into a single breadcrumb row:
 *   Folder / 2026 / Plan / 里程碑
 * Tasks at the end stay as children of the merged row.
 */
function pathChildKind(kind: string): boolean {
  return kind === "folder" || kind === "file" || kind === "heading";
}

function canMergePath(parent: string, child: string): boolean {
  if (!pathChildKind(parent) || !pathChildKind(child)) return false;
  if (parent === "folder") return child === "folder" || child === "file";
  if (parent === "file") return child === "heading";
  if (parent === "heading") return child === "heading";
  return false;
}

function compressPathNode(node: TreeNode): TreeNode {
  const children = node.children.map(compressPathNode);
  const child = children[0];
  if (children.length === 1 && child && canMergePath(node.kind, child.kind)) {
    const duplicateLabel =
      node.label.toLocaleLowerCase() === child.label.toLocaleLowerCase();
    return {
      ...node,
      label: duplicateLabel ? node.label : `${node.label} / ${child.label}`,
      children: child.children,
      filePath: child.filePath ?? node.filePath,
      sublabel: child.sublabel ?? node.sublabel,
      order: node.order ?? child.order,
    };
  }
  return { ...node, children };
}

function compressPathChains(nodes: TreeNode[]): TreeNode[] {
  return nodes.map(compressPathNode);
}

interface FolderBucket {
  name: string;
  path: string;
  folders: Map<string, FolderBucket>;
  files: Map<string, ParsedTask[]>;
}

function emptyFolder(name: string, path: string): FolderBucket {
  return { name, path, folders: new Map(), files: new Map() };
}

function folderNodes(bucket: FolderBucket, prefix = ""): TreeNode[] {
  const label = prefix
    ? bucket.name
      ? `${prefix} / ${bucket.name}`
      : prefix
    : bucket.name;
  const folderChildren = [...bucket.folders.values()];
  const hasFiles = bucket.files.size > 0;

  // Empty ancestors never get their own row. A single-child chain is merged
  // into the child; a fork distributes the parent path to every branch, so
  // each row is a complete breadcrumb such as "Clients / Acme / 2026".
  if (!hasFiles && folderChildren.length === 1) {
    return folderNodes(folderChildren[0], label);
  }
  if (!hasFiles && folderChildren.length > 1) {
    return folderChildren.flatMap((child) => folderNodes(child, label));
  }

  const children: TreeNode[] = [];
  for (const folder of folderChildren) {
    children.push(...folderNodes(folder, ""));
  }
  for (const [path, tasks] of bucket.files) {
    const fileChildren = buildFileTree(path, tasks);
    const node: TreeNode = {
      key: `file:${path}`,
      kind: "file",
      label: fileStem(path),
      sublabel: path,
      filePath: path,
      children: fileChildren,
      counts: emptyCounts(),
    };
    finaliseCounts(node);
    children.push(node);
  }
  children.sort((a, b) => {
    if (a.kind !== b.kind) {
      if (a.kind === "folder") return -1;
      if (b.kind === "folder") return 1;
    }
    return a.label.localeCompare(b.label, "zh-Hans-CN", { numeric: true });
  });
  const node: TreeNode = {
    key: `folder:${bucket.path}`,
    kind: "folder",
    label,
    sublabel: bucket.path || undefined,
    children,
    counts: emptyCounts(),
  };
  finaliseCounts(node);
  return [node];
}

/** Folder -> file -> heading -> task. */
export function buildFolderTree(tasks: ParsedTask[]): TreeNode[] {
  const root = emptyFolder("", "");
  for (const task of tasks) {
    const parts = task.filePath.split("/");
    parts.pop();
    let bucket = root;
    for (const part of parts) {
      let next = bucket.folders.get(part);
      if (!next) {
        next = emptyFolder(part, bucket.path ? `${bucket.path}/${part}` : part);
        bucket.folders.set(part, next);
      }
      bucket = next;
    }
    const fileKey = task.filePath;
    const list = bucket.files.get(fileKey);
    if (list) list.push(task);
    else bucket.files.set(fileKey, [task]);
  }
  // Files are stored by full path so nested folders keep working links.
  const nodes: TreeNode[] = [];
  for (const folder of root.folders.values()) {
    nodes.push(...folderNodes(folder));
  }
  for (const [path, fileTasks] of root.files) {
    const node: TreeNode = {
      key: `file:${path}`,
      kind: "file",
      label: fileStem(path),
      sublabel: path,
      filePath: path,
      children: buildFileTree(path, fileTasks),
      counts: emptyCounts(),
    };
    finaliseCounts(node);
    nodes.push(node);
  }
  const compressed = compressPathChains(nodes);
  compressed.sort((a, b) => {
    if (a.kind !== b.kind) {
      if (a.kind === "folder") return -1;
      if (b.kind === "folder") return 1;
    }
    return a.label.localeCompare(b.label, "zh-Hans-CN", { numeric: true });
  });
  for (const node of compressed) finaliseCounts(node);
  return compressed;
}

function buildFileList(tasks: ParsedTask[]): TreeNode[] {
  const byFile = new Map<string, ParsedTask[]>();
  for (const task of tasks) {
    const list = byFile.get(task.filePath);
    if (list) list.push(task);
    else byFile.set(task.filePath, [task]);
  }
  const nodes: TreeNode[] = [];
  for (const [path, fileTasks] of [...byFile.entries()].sort((a, b) =>
    a[0].localeCompare(b[0], "zh-Hans-CN", { numeric: true }),
  )) {
    const node: TreeNode = {
      key: `file:${path}`,
      kind: "file",
      label: fileStem(path),
      sublabel: path,
      filePath: path,
      children: buildFileTree(path, fileTasks),
      counts: emptyCounts(),
    };
    finaliseCounts(node);
    nodes.push(node);
  }
  const compressed = compressPathChains(nodes);
  compressed.sort((a, b) =>
    a.label.localeCompare(b.label, "zh-Hans-CN", { numeric: true }),
  );
  for (const node of compressed) finaliseCounts(node);
  return compressed;
}

function groupNodes(
  tasks: ParsedTask[],
  kind: "person" | "tag",
): TreeNode[] {
  const groups = new Map<
    string,
    { label: string; tasks: ParsedTask[] }
  >();
  const unassigned: ParsedTask[] = [];

  for (const task of tasks) {
    const values =
      kind === "person" ? task.people : task.tags;
    if (values.length === 0) {
      unassigned.push(task);
      continue;
    }
    for (const value of values) {
      const key = value.toLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = { label: value, tasks: [] };
        groups.set(key, group);
      }
      group.tasks.push(task);
    }
  }

  const nodes: TreeNode[] = [];
  const makeGroup = (
    key: string,
    label: string,
    groupTasks: ParsedTask[],
    isUnassigned: boolean,
  ): TreeNode => {
    const taskNodes = [...groupTasks]
      .sort(
        (a, b) =>
          a.filePath.localeCompare(b.filePath, "zh-Hans-CN", {
            numeric: true,
          }) || a.line - b.line,
      )
      .map((task) => flatTaskNode(task, `${key}:`));
    const node: TreeNode = {
      key,
      kind: isUnassigned ? "unassigned" : kind,
      label,
      groupValue: isUnassigned ? undefined : label,
      children: taskNodes,
      counts: emptyCounts(),
    };
    finaliseCounts(node);
    return node;
  };

  for (const [key, group] of groups) {
    nodes.push(makeGroup(`${kind}:${key}`, group.label, group.tasks, false));
  }
  nodes.sort((a, b) => {
    if (a.counts.total !== b.counts.total) {
      return b.counts.total - a.counts.total;
    }
    return a.label.localeCompare(b.label, "zh-Hans-CN", { numeric: true });
  });
  if (unassigned.length > 0) {
    nodes.push(
      makeGroup(
        kind === "person" ? "person:__none__" : "tag:__none__",
        kind === "person" ? "未指派人物" : "无标签",
        unassigned,
        true,
      ),
    );
  }
  return nodes;
}

function buildStatusNodes(tasks: ParsedTask[], statuses: TaskStatus[]): TreeNode[] {
  const nodes: TreeNode[] = [];
  for (const status of STATUS_ORDER) {
    if (!statuses.includes(status)) continue;
    const groupTasks = tasks.filter((task) => task.status === status);
    if (groupTasks.length === 0) continue;
    const taskNodes = [...groupTasks]
      .sort(
        (a, b) =>
          a.filePath.localeCompare(b.filePath, "zh-Hans-CN", {
            numeric: true,
          }) || a.line - b.line,
      )
      .map((task) => flatTaskNode(task, `status:${status}:`));
    const node: TreeNode = {
      key: `status:${status}`,
      kind: "status",
      label: STATUS_LABELS[status],
      groupValue: status,
      children: taskNodes,
      counts: emptyCounts(),
      order: STATUS_ORDER.indexOf(status),
    };
    finaliseCounts(node);
    nodes.push(node);
  }
  return nodes;
}

export function buildTree(
  tasks: ParsedTask[],
  groupBy: GroupBy,
  filter: FilterState,
): {
  nodes: TreeNode[];
  baseTasks: ParsedTask[];
  visibleTasks: ParsedTask[];
  baseCounts: StatusCounts;
  counts: StatusCounts;
} {
  const baseTasks = filterBaseTasks(tasks, filter);
  const baseCounts = countsFor(baseTasks);
  const visibleTasks = baseTasks.filter((task) =>
    filter.statuses.includes(task.status),
  );
  let nodes: TreeNode[];
  switch (groupBy) {
    case "file":
      nodes = buildFileList(visibleTasks);
      break;
    case "person":
      nodes = groupNodes(visibleTasks, "person");
      break;
    case "tag":
      nodes = groupNodes(visibleTasks, "tag");
      break;
    case "status":
      nodes = buildStatusNodes(visibleTasks, filter.statuses);
      break;
    case "folder":
    default:
      nodes = buildFolderTree(visibleTasks);
      break;
  }
  return {
    nodes,
    baseTasks,
    visibleTasks,
    baseCounts,
    counts: countsFor(visibleTasks),
  };
}

/** All distinct tags / people, for filter menus and summaries. */
export function collectFacets(tasks: ParsedTask[]): {
  tags: string[];
  people: string[];
} {
  const tags = new Map<string, string>();
  const people = new Map<string, string>();
  for (const task of tasks) {
    for (const tag of task.tags) {
      const key = tag.toLowerCase();
      if (!tags.has(key)) tags.set(key, tag);
    }
    for (const person of task.people) {
      const key = person.toLowerCase();
      if (!people.has(key)) people.set(key, person);
    }
  }
  const byLabel = (a: string, b: string): number =>
    a.localeCompare(b, "zh-Hans-CN", { numeric: true });
  return {
    tags: [...tags.values()].sort(byLabel),
    people: [...people.values()].sort(byLabel),
  };
}

/** Exposed for tooltips / management summaries. */
export function unfinishedCount(task: ParsedTask): number {
  return countTaskTree(task).todo + countTaskTree(task).inProgress;
}

export function displayFolderName(path: string): string {
  return path.length > 0 ? baseName(path) : "根目录";
}
