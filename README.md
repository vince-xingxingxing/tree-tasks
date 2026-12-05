# Task Forest

Task Forest collects every checkbox task in your vault into a single tree. It understands three non-todo states, writes an updated timestamp whenever a task changes, groups tasks by folder, file, person, tag or state, and can open itself as a home page on startup.

![Task Forest grouped by folder](docs/task-tree.png)

## Features

- **Vault-wide collection**: scans every Markdown note for `- [ ]` tasks and keeps their file, heading and indentation hierarchy.
- **Four states**: todo, in progress, done and cancelled — switch them from the tree, the context menu or a command.
- **Scheduled tasks**: pick one note to hold `every …` definitions; due tasks are written back to it automatically.
- **Recurring tasks**: a `🔁 every week` rule on a task writes the next occurrence when you complete it.
- **Update timestamps**: when a state changes, `🕒 2026-12-05 18:07` is appended to the line, replacing the previous timestamp and preserving a trailing `^block-id`.
- **Tree view**: folder → file → heading → task → subtask, all collapsible, with open/total counts on every node.
- **Metadata rendering**: tags, `@people`, dates and `[[wikilinks]]` become coloured pills; overdue and due-today tasks get their own markers.
- **Grouping**: by folder, file, person, tag or state; clicking a tag or a person filters the tree instantly.
- **Adjustable row spacing**: Settings → Task Forest → Layout → "Task row spacing" changes the tree spacing between 0.8 and 2.0 without touching note text.
- **Red reminders**: unfinished tasks can be flagged in red within N days, by due date or by last update (default: due within 3 days).
- **Path tinting**: folder path rows can use a light tint (default `#e8f2ff`), pick a colour or turn it off in Settings.
- **Home page**: opens and pins the task tree tab on startup; it can also be opened any time from the ribbon or the command palette.
- **Scan management**: include folders, exclude folders (default `.trash`) and hide tasks finished more than N days ago.
- **Fully local**: no network access and no uploads; edits go straight back to the source Markdown after the plugin checks that the line is unchanged.

## Screenshots

| Grouped by person | Management and archiving |
| --- | --- |
| ![Grouped by person](docs/task-tree-person.png) | ![Management panel](docs/task-tree-manage.png) |

| Dark mode | Mobile |
| --- | --- |
| ![Dark mode](docs/task-tree-dark.png) | ![Mobile](docs/task-tree-mobile.png) |

## Task syntax

```markdown
- [ ] Draft a proposal #work @alice 📅 2026-12-12
- [...] Something in progress ⏳ 2026-12-10
- [/] Dropping this one
- [x] Finished already 🕒 2026-12-01 10:00
  - [ ] Subtasks can nest further
```

### Status markers

| Markdown | Meaning | Notes |
| --- | --- | --- |
| `- [ ]` | Todo | Always a space |
| `- [x]` | Done | `[X]` and `[✓]` are accepted too |
| `- [/]` | Cancelled | `[-]` is accepted too (this plugin defines `/` as cancelled) |
| `- [...]` | In progress | `[>]` and `[…]` are accepted too |

An unchecked task is always `[ ]`. The in-progress, done and cancelled markers can be changed in Settings (1–3 characters), but the aliases above keep their meaning so existing notes keep working.

### Metadata

| Syntax | Rendering |
| --- | --- |
| `#work` / `#project/alpha` | Coloured tag pill; click to filter by tag, including sub-tags |
| `@alice` / `@张三` | Person pill with initials; click to filter by person |
| `[[Design system]]` | Link pill; click to open the note |
| `📅 2026-12-12` / `due:2026-12-12` | Due date; today, tomorrow and overdue are highlighted |
| `⏳ 2026-12-10` / `scheduled:` | Scheduled date |
| `🛫 2026-12-01` / `start:` | Start date |
| `✅ 2026-12-01` / `❌ 2026-12-02` | Done / cancelled date, used as an archive-time fallback |
| `2026-12-05` | Plain date pill |
| `🕒 2026-12-05 18:07` | Timestamp maintained by the plugin; hidden from the title and shown at the end of the row |

Tags, dates and people may be written in Chinese. Dates use `YYYY-MM-DD` and also accept `/` as the separator.

### Update timestamp

When you change a task's state in the tree, through the context menu or through a command, the plugin:

1. replaces the character inside the checkbox brackets;
2. removes an existing timestamp at the end of the line;
3. appends the new `prefix + time` at the end of the line;
4. keeps a trailing `^block-id` after the timestamp.

The prefix and format are configurable; the defaults are `🕒` and `YYYY-MM-DD HH:mm`. Archiving uses this timestamp first and falls back to the `✅` / `❌` dates when it is missing.

### Recurring tasks

Add a `🔁 every …` rule to a task line. Completing the task keeps the finished line and writes the next occurrence directly below its subtasks:

```markdown
- [ ] Water the plants 🔁 every week 📅 2026-12-07
- [ ] Pay rent 🔁 every month 📅 2026-01-31
- [ ] Standup notes 🔁 every monday
- [ ] Weekly review 🔁 每 2 周
```

Supported rules: `every day`, `every 2 weeks`, `every month`, `every year`, `every monday` … `every sunday`, and the Chinese forms `每天 / 每周 / 每月 / 每年 / 每 N 天 / 周 / 月 / 年`.

When a recurring task is marked done:

- the finished line keeps its state and update stamp;
- a new unchecked copy is inserted after the task's subtasks, with `📅` / `⏳` / `🛫` (or `due:` / `scheduled:` / `start:`) moved forward by the rule;
- `✅` / `❌` completion dates, the old update stamp and the `^block-id` are not copied;
- month and year rules clamp to shorter months, so 2026-01-31 plus one month is 2026-02-28.

Turn it off in Settings → Task Forest → Recurring tasks. The rule is still parsed and shown as a pill on the task row.

## Scheduled tasks

Choose a note under **Settings → Task Forest → Scheduled tasks → Storage page**, or open the manager with the **Manage scheduled tasks** command. The note holds its definitions in a fenced block:

````markdown
```task-forest
version: 1
tasks:
  - id: s_ab12cd
    title: Water the plants
    rule: every week
    start: 2026-12-01
    next: 2026-12-08
    tags:
      - home
    people:
      - Alice
```
````

- `rule` uses the same grammar as inline recurring tasks: `every day`, `every 2 weeks`, `every month`, `every monday`, `每 2 周`.
- `next` is the first occurrence the plugin has not written yet.
- Create, edit and delete definitions from the manager panel; it edits the block for you and can generate due tasks right away.
- Due definitions are checked when Obsidian starts, after a rescan (at most once a minute) and on demand. Each one appends a single task line to the storage note, e.g. `- [ ] Water the plants #home @Alice 📅 2026-12-01`, then moves `next` forward.
- Only the earliest missed occurrence is written, so a long break produces one overdue task instead of a pile.
- Generated tasks are ordinary tasks: they show up in the tree, and completing them does not create another one — the next date comes from the definition.
- The note is created on first save if it does not exist yet.

## Views

The group selector at the top supports:

- **Folder**: the default view, keeping the directory hierarchy, file headings and task indentation. Folders with no direct tasks do not get their own row; their path is folded into the child folder that has data, for example `Clients / Acme / 2026`.
- **Path compression**: consecutive single-child chains in folders, files and headings collapse into one row, for example `Toolbox / vibe coding tools / claude-skills-research / research / library guide`. When empty folders branch, the parent path is distributed to each branch; file and heading chains stop merging at a branch or at a direct task.
- **File**: a flat list of notes; single-child heading chains inside a file also collapse into one path row.
- **Person**: grouped by `@person`; a task with several assignees appears under each of them.
- **Tag**: grouped by tag; untagged tasks go to "No tag".
- **State**: grouped by todo / in progress / done / cancelled.

Other interactions:

- Clicking the checkbox cycles todo → in progress → done → cancelled → todo and updates the timestamp each time.
- Right-click a task, click the trailing `⋯`, or press `M` to open the four-state menu.
- Clicking a task title jumps to the matching line in the source note.
- Clicking the button at the end of a file row, or double-clicking the row, opens the file.
- State pills, the search box and tag/person pills filter instantly.
- The ring at the top shows the completion rate inside the current filter.

## Home page

Obsidian has no system-level "home page", so the plugin provides the equivalent:

- **Open the task tree on startup**: opens the tree once the workspace is ready.
- **Pin the task tree tab**: the tab stays pinned and is not replaced when you open other notes.
- The **"Open task tree as pinned home tab"** command turns both settings on.
- The tree icon in the left ribbon opens the tree at any time.

With both settings off, the plugin never opens anything by itself.

## Management

Both the settings tab and the "Scan and archive" panel inside the tree let you:

- add or remove **included folders**; leave it empty to scan the whole vault, otherwise only these folders and their subfolders are read.
- add or remove **excluded folders**; exclusion always wins, even when a folder is also included. `.trash` is excluded by default and the Obsidian configuration folder is always skipped.
- enable **archive hiding** to hide tasks finished or cancelled more than N days ago (1–3650).
- choose whether to also hide finished tasks that have no timestamp.

Archiving only affects what the tree shows; it never deletes or edits notes. Changing the included or excluded folders triggers a rescan immediately.

## Installation

### From the community directory (after approval)

Open **Settings → Community plugins → Browse**, search for **Task Forest**, then install and enable it.

### From the zip

1. Download and unzip `task-forest-1.2.0.zip` to get a `task-forest/` folder containing `main.js`, `manifest.json`, `styles.css` and `LICENSE`.
2. Put the folder into your vault:

   ```text
   <your vault>/.obsidian/plugins/task-forest/
   ```

3. In Obsidian, open Settings → Community plugins → turn off Restricted mode → reload installed plugins.
4. Enable **Task Forest**.
5. The tree opens on first start; turn off "Open task tree on startup" if you don't want that.

Mobile is supported: put the same folder into the mobile vault's `.obsidian/plugins/task-forest/`.

### From source

```bash
npm install
npm run build       # produces main.js
npm test            # 68 unit and integration tests
```

Copy `main.js`, `manifest.json` and `styles.css` into `<vault>/.obsidian/plugins/task-forest/` and enable the plugin in Obsidian.

### Release package

```bash
npm run build       # production main.js, no source map
npm run package     # dist/task-forest/ + dist/task-forest-1.2.0.zip
```

See [PUBLISHING.md](PUBLISHING.md) for the steps that publish to the community directory.

## Development

```bash
npm run dev          # esbuild watch, builds main.js
npm run typecheck    # tsc --noEmit
npm test             # vitest: parser, writeback, tree, plugin integration
npm run preview      # builds the preview page; open preview/index.html
```

`preview/index.html` is a standalone design preview that renders sample data with the real `renderTree` and `styles.css`; it accepts `?group=person`, `?manage=1`, `?dark=1` and `?mobile=1`. It is not part of the plugin build.

Layout:

```text
src/
  parser.ts            task line, metadata, heading and indentation parsing
  writeback.ts         state rewriting and timestamp writeback
  scanner.ts           vault scanning and incremental cache
  tree.ts              filtering, hierarchy rebuilding and grouping
  ui/render-tree.ts    DOM rendering of trees, tasks and pills
  view.ts              the task tree view (home page)
  settings.ts          settings tab
  main.ts              plugin entry, commands, editor menu
tests/                 parser, writeback, tree and mocked-Obsidian integration tests
preview/               standalone visual preview
```

### Design notes

- Before writing, the plugin re-checks the original line text: if the note changed after the view was rendered, it does not overwrite the newer content; it refreshes and tells you instead.
- The filtered hierarchy is rebuilt from the visible tasks: if a parent is hidden, matching children are promoted to the nearest visible ancestor instead of disappearing with it.
- The tree reads Markdown only and does not depend on the Tasks plugin; `/` means "cancelled" here, which differs from the Tasks convention.
- People are written as `@name`; enable "Treat [[wikilinks]] as people" in Settings if you want `[[Alice]]` to count as a person too.
- Changing the timestamp prefix makes older timestamps unreadable, so keep the default `🕒` or migrate them first.

## Languages

[English](README.md) | [简体中文](README.zh-CN.md)

## License

MIT
