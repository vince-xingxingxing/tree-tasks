import { setIcon } from "obsidian";
import type { FilterState, GroupBy, ParsedTask } from "../src/types";
import { parseContent, parseSettingsFrom } from "../src/parser";
import { buildTree } from "../src/tree";
import { renderTree } from "../src/ui/render-tree";
import { DEFAULT_SETTINGS, GROUP_LABELS, STATUS_LABELS, STATUS_ORDER } from "../src/utils";
import { el, text } from "../src/ui/dom";

// The shared DOM helpers use Obsidian's globals; provide stand-ins in the
// standalone preview page, which does not run inside Obsidian.
const scope = globalThis as unknown as Record<string, unknown>;
scope.activeDocument ??= document;
scope.createEl ??= (tag: string) => document.createElement(tag);


const DOCS: Record<string, string> = {
  "Projects/Website Redesign.md": `# 首页改版

- [ ] 确认首页信息架构 #design @Mia 📅 2026-12-08
  - [ ] 梳理导航分组 #research @Mia
  - [...] 画三版首屏草图 #design @Noah 🕒 2026-12-05 14:20
- [x] 竞品视觉走查 #research @陈晨 🕒 2026-12-01 10:00
- [ ] 与开发确认动效范围 @Noah @Mia #frontend 📅 2026-12-03

## 素材
- [ ] 导出图标 #design 🕒 2026-12-04 09:00
`,
  "Projects/Launch Plan.md": `# 发布计划

- [...] 准备发布 checklist #ops @陈晨 🕒 2026-12-05 09:10
- [ ] 邀请内测用户 #growth @Mia 📅 2026-12-05
- [/] 旧版落地页改版 #design 🕒 2026-11-20 16:00
- [ ] 归档旧素材
  - [x] 整理 Figma 文件 @Noah 🕒 2026-11-28 11:00
- [ ] 整理发布物料 ⏳ 2026-12-10 #ops @Noah
`,
  "Areas/Operations.md": `## 每周例会

- [ ] 周报汇总 #ops @陈晨 📅 2026-12-05
- [x] 清理收件箱 🕒 2026-12-04 08:30
`,
  "Projects/Website/2026/Q1/Redesign.md": `# 改版

- [ ] 评审新版首页 #design @Mia 📅 2026-12-15
`,
  "Clients/Acme/2026/Brief.md": `# 客户

- [ ] 准备 Acme 提案 #client @Mia 📅 2026-12-18
`,
  "Clients/Beta/2026/Brief.md": `# 客户

- [ ] 整理 Beta 反馈 #client @Noah
`,
  "Inbox.md": `- [ ] 给 @Noah 发设计评审邀请 📅 2026-12-04
- [ ] 续订域名 #ops 📅 2026-12-20
- [...] 阅读《Shape Up》 #research
- [ ] 更新 [[设计系统]] 文档 #design @Mia
`,
};

const params = new URLSearchParams(window.location.search);
const groupBy = (params.get("group") ?? "folder") as GroupBy;
const dark = params.get("dark") === "1";
const mobile = params.get("mobile") === "1";
const manageOpen = params.get("manage") === "1";
const now = new Date(2026, 11, 5, 18, 7).getTime();

if (dark) document.body.classList.add("theme-dark");

const settings = parseSettingsFrom(DEFAULT_SETTINGS);
const tasks: ParsedTask[] = [];
for (const [path, content] of Object.entries(DOCS)) {
  tasks.push(...parseContent(path, content, settings));
}

const filter: FilterState = {
  statuses: [...STATUS_ORDER],
  search: "",
  tag: null,
  person: null,
  filePath: null,
  hideArchived: false,
  archiveAfterDays: 7,
  hideUntimedArchived: false,
  now,
};
const result = buildTree(tasks, groupBy, filter);

const stage = document.getElementById("app")!;
stage.className = "preview-stage";
const frame = el("div", "preview-window", stage);
if (mobile) frame.classList.add("is-mobile");
const shell = el("div", "task-forest-view tf-root", frame);
const previewLineHeight = params.get("line");
if (previewLineHeight) {
  shell.style.setProperty("--tf-task-line-height", previewLineHeight);
}

const header = el("header", "tf-header", shell);
const hero = el("div", "tf-hero", header);
const heroMain = el("div", "tf-hero-main", hero);
text(el("div", "tf-eyebrow", heroMain), "TASK FOREST");
text(el("h1", "tf-heading", heroMain), "任务树");
const counts = result.baseCounts;
text(
  el("div", "tf-subtitle", heroMain),
  `${counts.total} 个任务 · ${counts.todo + counts.inProgress} 个未完成 · ${counts.cancelled} 个已取消`,
);

const percent = Math.round((counts.done / counts.total) * 100);
const ring = el("div", "tf-ring", hero);
ring.style.setProperty("--tf-progress", `${percent}%`);
text(el("div", "tf-ring-inner", ring), `${percent}%`);

const toolbar = el("div", "tf-toolbar", header);
const search = el("label", "tf-search", toolbar);
setIcon(el("span", "tf-search-icon", search), "search");
const input = el("input", "tf-search-input", search);
input.type = "search";
input.placeholder = "搜索任务、标签、人物…";
input.value = "";

const selectWrap = el("label", "tf-select-wrap", toolbar);
setIcon(el("span", "tf-select-icon", selectWrap), "list-tree");
const select = el("select", "tf-select", selectWrap);
for (const group of ["folder", "file", "person", "tag", "status"] as GroupBy[]) {
  const option = el("option", "", select);
  option.value = group;
  option.textContent = GROUP_LABELS[group];
}
select.value = groupBy;

for (const [iconName, active] of [
  ["file-text", false],
  ["sliders-horizontal", manageOpen],
  ["refresh-cw", false],
] as Array<[string, boolean]>) {
  const button = el("button", `tf-icon-btn${active ? " is-active" : ""}`, toolbar);
  button.type = "button";
  setIcon(button, iconName);
}

const statusRow = el("div", "tf-status-row", header);
const all = el("button", "tf-pill tf-pill--all is-active", statusRow);
all.type = "button";
text(all, "全部");
text(el("span", "tf-pill-count", all), String(counts.total));
for (const status of STATUS_ORDER) {
  const button = el(
    "button",
    `tf-pill tf-pill--${status} is-active`,
    statusRow,
  );
  button.type = "button";
  el("span", `tf-pill-dot tf-status-dot--${status}`, button);
  text(button, STATUS_LABELS[status]);
  text(el("span", "tf-pill-count", button), String(counts[status]));
}

if (manageOpen) {
  const panel = el("section", "tf-manage is-open", shell);
  const head = el("div", "tf-manage-head", panel);
  const headText = el("div", "", head);
  text(el("div", "tf-manage-title", headText), "扫描与归档管理");
  text(
    el("div", "tf-manage-desc", headText),
    "分别设置要包含和排除的文件夹，并隐藏搁置太久的已完成任务。",
  );
  const close = el("button", "tf-icon-btn", head);
  close.type = "button";
  setIcon(close, "x");

  const grid = el("div", "tf-manage-grid", panel);
  const folders = el("div", "tf-manage-section", grid);
  text(el("div", "tf-manage-label", folders), "扫描范围");
  text(
    el("div", "tf-manage-hint", folders),
    "包含列表留空时扫描全库；设置后只读取这些文件夹。排除始终优先。",
  );

  const includeBlock = el("div", "tf-manage-folder-block", folders);
  text(el("div", "tf-manage-sublabel", includeBlock), "仅包含（留空 = 全部）");
  const includeChips = el("div", "tf-folder-chips", includeBlock);
  for (const folder of ["知识体系", "工具收集"]) {
    const chip = el("div", "tf-folder-chip", includeChips);
    setIcon(el("span", "tf-folder-chip-icon", chip), "folder");
    text(chip, folder);
    const remove = el("button", "tf-folder-chip-remove", chip);
    remove.type = "button";
    setIcon(remove, "x");
  }
  const includeAdd = el("div", "tf-folder-add", includeBlock);
  const includeInput = el("input", "tf-input", includeAdd);
  includeInput.type = "text";
  includeInput.placeholder = "输入或选择要包含的文件夹…";
  const includeButton = el("button", "tf-btn tf-btn--small", includeAdd);
  includeButton.type = "button";
  text(includeButton, "添加");

  const excludeBlock = el("div", "tf-manage-folder-block", folders);
  text(el("div", "tf-manage-sublabel", excludeBlock), "排除（优先）");
  const chips = el("div", "tf-folder-chips", excludeBlock);
  for (const folder of [".trash", "Archive/2024", "Templates"]) {
    const chip = el("div", "tf-folder-chip", chips);
    setIcon(el("span", "tf-folder-chip-icon", chip), "folder-x");
    text(chip, folder);
    const remove = el("button", "tf-folder-chip-remove", chip);
    remove.type = "button";
    setIcon(remove, "x");
  }
  const addRow = el("div", "tf-folder-add", excludeBlock);
  const folderInput = el("input", "tf-input", addRow);
  folderInput.type = "text";
  folderInput.placeholder = "输入或选择要排除的文件夹…";
  const add = el("button", "tf-btn tf-btn--small", addRow);
  add.type = "button";
  text(add, "添加");

  const archive = el("div", "tf-manage-section", grid);
  text(el("div", "tf-manage-label", archive), "归档隐藏");
  text(
    el("div", "tf-manage-hint", archive),
    "依据任务最后的更新时间判断；没有时间戳的任务默认保留。",
  );
  const toggle = el("label", "tf-check-line", archive);
  const toggleInput = el("input", "", toggle);
  toggleInput.type = "checkbox";
  toggleInput.checked = true;
  text(toggle, "隐藏完成 / 取消超过指定天数的任务");
  const daysRow = el("label", "tf-days-row", archive);
  const daysInput = el("input", "tf-number", daysRow);
  daysInput.type = "number";
  daysInput.value = "14";
  text(daysRow, "天");
  const untimed = el("label", "tf-check-line", archive);
  const untimedInput = el("input", "", untimed);
  untimedInput.type = "checkbox";
  text(untimed, "同时隐藏没有更新时间的已完成 / 取消任务");

  const actions = el("div", "tf-manage-actions", panel);
  const save = el("button", "tf-btn tf-btn--primary", actions);
  save.type = "button";
  text(save, "保存并重新扫描");
  const reset = el("button", "tf-btn", actions);
  reset.type = "button";
  text(reset, "撤销更改");
  const full = el("button", "tf-btn tf-btn--ghost", actions);
  full.type = "button";
  text(full, "打开完整设置");
}

const treeWrap = el("div", "tf-tree-wrap", shell);
const treeHost = el("div", "tf-tree-host", treeWrap);
renderTree(
  treeHost,
  result.nodes,
  {
    onCycleStatus: () => undefined,
    onToggleCollapse: () => undefined,
    onOpenTask: () => undefined,
    onOpenFile: () => undefined,
    onTag: () => undefined,
    onPerson: () => undefined,
    onWikilink: () => undefined,
    onMenu: () => undefined,
  },
  {
    collapsed: new Set<string>(),
    now,
    showUpdated: true,
    urgentMode: DEFAULT_SETTINGS.urgentMode,
    urgentDays: DEFAULT_SETTINGS.urgentDays,
    showFilePaths: groupBy === "file",
  },
);

const footer = el("footer", "tf-footer", shell);
text(
  el("span", "tf-footer-stat", footer),
  `扫描 ${Object.keys(DOCS).length} 个文件 · ${tasks.length} 个任务`,
);
text(el("span", "tf-footer-stat", footer), "未纳入扫描 3 个文件");
text(el("span", "tf-footer-stat tf-footer-time", footer), "更新于 18:07");

if (params.get("debug") === "1") {
  const out = el("pre", "", document.body);
  out.id = "debug";
  out.textContent = JSON.stringify({
    inner: [window.innerWidth, window.innerHeight],
    frame: frame.getBoundingClientRect().toJSON(),
    footer: footer.getBoundingClientRect().toJSON(),
    tree: treeWrap.getBoundingClientRect().toJSON(),
    shellStyle: {
      height: getComputedStyle(shell).height,
      display: getComputedStyle(shell).display,
      flex: getComputedStyle(shell).flex,
    },
    frameStyle: {
      height: getComputedStyle(frame).height,
      display: getComputedStyle(frame).display,
      overflow: getComputedStyle(frame).overflow,
    },
    treeStyle: {
      height: getComputedStyle(treeWrap).height,
      flex: getComputedStyle(treeWrap).flex,
      minHeight: getComputedStyle(treeWrap).minHeight,
    },
  });
}


