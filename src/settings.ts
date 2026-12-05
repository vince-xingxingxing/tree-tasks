import {
  App,
  Modal,
  Notice,
  PluginSettingTab,
  Setting,
  setIcon,
} from "obsidian";
import type TaskForestPlugin from "./main";
import type { MarkerConfig, TaskForestSettings } from "./types";
import {
  DEFAULT_SETTINGS,
  GROUP_LABELS,
  STAMP_FORMATS,
  normaliseFolder,
} from "./utils";
import { normaliseMarkers } from "./parser";
import { clear, el, text } from "./ui/dom";
import { FileSuggest } from "./ui/file-suggest";
import { FolderSuggest } from "./ui/folder-suggest";

const MARKER_FIELDS: Array<{
  key: Exclude<keyof MarkerConfig, "todo">;
  label: string;
  description: string;
  fallback: string;
}> = [
  {
    key: "inProgress",
    label: "进行中标记",
    description: "写在方括号里的内容，默认为 [...]；同时始终识别 ... 和 >。",
    fallback: "...",
  },
  {
    key: "done",
    label: "完成标记",
    description: "默认为 [x]；同时始终识别 [X] 与 [✓]。",
    fallback: "x",
  },
  {
    key: "cancelled",
    label: "取消标记",
    description: "默认为 [/]；同时始终识别 [-] 与 [/]。",
    fallback: "/",
  },
];

type FolderEditorOptions = {
  key: "includedFolders" | "excludedFolders";
  title: string;
  description: string;
  placeholder: string;
  emptyText: string;
  icon: string;
  removeVerb: string;
};

class ResetSettingsModal extends Modal {
  constructor(
    app: App,
    private readonly onConfirm: () => void,
  ) {
    super(app);
  }

  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("tf-modal");
    const title = el("h2", "tf-modal-title", contentEl);
    text(title, "重置任务树设置");
    const body = el("p", "tf-modal-text", contentEl);
    text(
      body,
      "启动、标记、更新时间、包含/排除文件夹和归档规则都会恢复默认。笔记里的任务不会被修改。",
    );
    const actions = el("div", "tf-modal-actions", contentEl);
    const cancel = el("button", "tf-btn", actions);
    cancel.type = "button";
    text(cancel, "取消");
    cancel.addEventListener("click", () => this.close());
    const confirm = el("button", "tf-btn tf-btn--danger", actions);
    confirm.type = "button";
    text(confirm, "确认重置");
    confirm.addEventListener("click", () => {
      this.onConfirm();
      this.close();
    });
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export class TaskForestSettingTab extends PluginSettingTab {
  private suppressChange = false;

  constructor(
    app: App,
    private readonly plugin: TaskForestPlugin,
  ) {
    super(app, plugin);
  }

  display(): void {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.addClass("tf-settings");

    const stats = this.plugin.scanner.getStats();
    const hero = el("div", "tf-settings-hero", containerEl);
    const mark = el("div", "tf-settings-mark", hero);
    setIcon(mark, "list-tree");
    const copy = el("div", "tf-settings-copy", hero);
    const title = el("h2", "tf-settings-title", copy);
    text(title, "任务树 Task Forest");
    const desc = el("p", "tf-settings-subtitle", copy);
    text(
      desc,
      "从整个库中收集复选框任务，按树状视图管理状态、标签、日期与人物。",
    );
    const statLine = el("p", "tf-settings-stat", copy);
    text(
      statLine,
      `已扫描 ${stats.files} 个文件 · 收集 ${stats.tasks} 个任务 · 未纳入 ${stats.excludedFiles} 个文件`,
    );

    this.section(
      "启动与首页",
      "Obsidian 没有系统级的首页设置，插件会在工作区就绪后自动打开任务树，并可将标签页固定住，形成稳定的首页。",
    );
    new Setting(containerEl)
      .setName("启动时打开任务树")
      .setDesc("每次启动 Obsidian 后自动打开任务树视图。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.openOnStartup)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ openOnStartup: value });
          }),
      );
    new Setting(containerEl)
      .setName("固定任务树标签页")
      .setDesc("打开任务树时固定该标签，避免被新打开的笔记替换。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.pinTab)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ pinTab: value });
            this.plugin.setPinnedAll(value);
          }),
      );
    new Setting(containerEl)
      .setName("默认分组")
      .setDesc("任务树默认按什么维度组织。")
      .addDropdown((dropdown) => {
        for (const group of ["folder", "file", "person", "tag", "status"] as const) {
          dropdown.addOption(group, GROUP_LABELS[group]);
        }
        dropdown
          .setValue(this.plugin.settings.defaultGroupBy)
          .onChange(async (value) => {
            if (
              value === "folder" ||
              value === "file" ||
              value === "person" ||
              value === "tag" ||
              value === "status"
            ) {
              await this.plugin.updateSettings({ defaultGroupBy: value });
            }
          });
      });
    new Setting(containerEl)
      .setName("默认仅显示当前笔记")
      .setDesc("新打开的任务树只显示当前笔记中的任务。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.onlyCurrentFileByDefault)
          .onChange(async (value) => {
            await this.plugin.updateSettings({
              onlyCurrentFileByDefault: value,
            });
          }),
      );

    this.section(
      "视图默认状态",
      "这些选项影响新打开的任务树；底部状态筛选条可以随时临时切换。",
    );
    new Setting(containerEl)
      .setName("默认显示已完成任务")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showCompletedByDefault)
          .onChange(async (value) => {
            await this.plugin.updateSettings({
              showCompletedByDefault: value,
            });
          }),
      );
    new Setting(containerEl)
      .setName("默认显示已取消任务")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.showCancelledByDefault)
          .onChange(async (value) => {
            await this.plugin.updateSettings({
              showCancelledByDefault: value,
            });
          }),
      );

    this.section(
      "视图与排版",
      "任务树的行距可以单独调整，不会影响 Obsidian 笔记正文或其他插件。",
    );
    new Setting(containerEl)
      .setName("任务行距")
      .setDesc("范围 0.8–2.0，1.55 为默认值；调小会同时收紧标题行高和任务行上下留白。过小会让多行标题偏挤。")
      .addSlider((slider) => {
        slider
          .setLimits(0.8, 2, 0.05)
          .setValue(this.plugin.settings.lineHeight)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ lineHeight: value });
          });
      });

    new Setting(containerEl)
      .setName("文件夹路径底纹")
      .setDesc("给任务树中的文件夹路径行添加浅色底纹。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.folderPathShade)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ folderPathShade: value });
          }),
      );
    new Setting(containerEl)
      .setName("底纹颜色")
      .setDesc("默认浅蓝色 #e8f2ff；建议选择浅色，深色主题会自动降低强度。")
      .addColorPicker((picker) =>
        picker
          .setValue(this.plugin.settings.folderPathColor)
          .onChange(async (value) => {
            if (/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/iu.test(value)) {
              await this.plugin.updateSettings({ folderPathColor: value });
            }
          }),
      );

    this.section(
      "红色提醒",
      "把需要关注的任务标题显示为红色。只影响未完成任务，不会修改笔记内容。",
    );
    new Setting(containerEl)
      .setName("标红依据")
      .setDesc("临近截止：截止日期在范围内或已逾期；最近更新：更新时间在范围内。")
      .addDropdown((dropdown) => {
        dropdown.addOption("due", "临近截止");
        dropdown.addOption("updated", "最近更新");
        dropdown.addOption("both", "两者任一");
        dropdown.addOption("off", "关闭");
        dropdown
          .setValue(this.plugin.settings.urgentMode)
          .onChange(async (value) => {
            if (
              value === "due" ||
              value === "updated" ||
              value === "both" ||
              value === "off"
            ) {
              await this.plugin.updateSettings({ urgentMode: value });
            }
          });
      });
    new Setting(containerEl)
      .setName("时间范围")
      .setDesc("1–30 天。默认 3 天；例如“临近截止 3 天”会把 3 天内到期和已逾期的任务标红。")
      .addSlider((slider) => {
        slider
          .setLimits(1, 30, 1)
          .setValue(this.plugin.settings.urgentDays)
          .onChange(async (value) => {
            await this.plugin.updateSettings({
              urgentDays: Math.min(30, Math.max(1, Math.round(value))),
            });
          });
      });

    this.section(
      "任务标记",
      "任务必须以列表符号开头，例如 - [ ] 任务。未勾选始终是 [ ]，其他状态可以自定义，同时兼容常见的 Obsidian 任务写法。",
    );
    for (const field of MARKER_FIELDS) {
      new Setting(containerEl)
        .setName(field.label)
        .setDesc(field.description)
        .addText((input) => {
          input
            .setPlaceholder(field.fallback)
            .setValue(this.plugin.settings.markers[field.key])
            .onChange(async (value) => {
              if (this.suppressChange) return;
              const cleaned = value.replace(/[\][\r\n]/gu, "").trim().slice(0, 3);
              const next = cleaned.length > 0 ? cleaned : field.fallback;
              const current = this.plugin.settings.markers[field.key];
              if (next === current) return;
              const reserved: Record<
                Exclude<keyof MarkerConfig, "todo">,
                string[]
              > = {
                inProgress: ["...", "…", ">"],
                done: ["x", "X", "✓", "✔"],
                cancelled: ["/", "-"],
              };
              const reservedByOthers = MARKER_FIELDS.filter(
                (entry) => entry.key !== field.key,
              ).some(
                (entry) =>
                  this.plugin.settings.markers[entry.key] === next ||
                  reserved[entry.key].includes(next),
              );
              if (reservedByOthers) {
                new Notice("这个标记保留给其他状态（x/✓ 完成、/ 取消、... 进行中）");
                this.suppressChange = true;
                input.setValue(current);
                this.suppressChange = false;
                return;
              }
              const markers: MarkerConfig = {
                ...this.plugin.settings.markers,
                [field.key]: next,
              };
              await this.plugin.updateSettings({ markers });
              this.plugin.scheduleRescan(200);
            });
        });
    }
    new Setting(containerEl)
      .setName("恢复默认标记")
      .setDesc("进行中 [...] · 完成 [x] · 取消 [/]。")
      .addButton((button) =>
        button.setButtonText("恢复").onClick(async () => {
          await this.plugin.updateSettings({
            markers: { ...DEFAULT_SETTINGS.markers },
          });
          await this.plugin.rescan();
          this.display();
        }),
      );

    this.section(
      "更新时间",
      "任务状态改变时，插件会更新行尾的时间戳，例如 “🕒 2026-12-05 18:07”。归档规则依据这个时间判断。",
    );
    new Setting(containerEl)
      .setName("写入更新时间")
      .setDesc("关闭后只修改状态标记，不写时间戳。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.stamp.enabled)
          .onChange(async (value) => {
            await this.plugin.updateSettings({
              stamp: { ...this.plugin.settings.stamp, enabled: value },
            });
          }),
      );
    new Setting(containerEl)
      .setName("时间前缀")
      .setDesc("用于识别和替换旧时间戳，例如 🕒 或 @updated。")
      .addText((input) => {
        input
          .setPlaceholder("🕒")
          .setValue(this.plugin.settings.stamp.prefix)
          .onChange(async (value) => {
            if (this.suppressChange) return;
            const next = value.trim() || DEFAULT_SETTINGS.stamp.prefix;
            if (next === this.plugin.settings.stamp.prefix) return;
            await this.plugin.updateSettings({
              stamp: { ...this.plugin.settings.stamp, prefix: next },
            });
            this.plugin.scheduleRescan(250);
          });
      });
    new Setting(containerEl)
      .setName("时间格式")
      .setDesc("只使用年、月、日、时、分，保证归档时间能被稳定解析。")
      .addDropdown((dropdown) => {
        for (const format of STAMP_FORMATS) dropdown.addOption(format, format);
        dropdown
          .setValue(this.plugin.settings.stamp.format)
          .onChange(async (value) => {
            if (!(STAMP_FORMATS as readonly string[]).includes(value)) return;
            await this.plugin.updateSettings({
              stamp: { ...this.plugin.settings.stamp, format: value },
            });
            this.plugin.scheduleRescan(200);
          });
      });
    new Setting(containerEl)
      .setName("在任务行显示更新时间")
      .setDesc("在任务行右侧显示相对时间（例如“3 天前”），鼠标悬停可看具体时间。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.stamp.showInView)
          .onChange(async (value) => {
            await this.plugin.updateSettings({
              stamp: { ...this.plugin.settings.stamp, showInView: value },
            });
            this.plugin.notifyViews();
          }),
      );

    this.section(
      "重复任务",
      "在任务行里写 🔁 every week 之类的规则；任务被标记为完成时，插件会在它的子任务之后写入下一次任务，日期（📅 ⏳ 🛫）按规则顺延。",
    );
    new Setting(containerEl)
      .setName("完成时自动创建下一次任务")
      .setDesc("关闭后重复规则仍会解析并显示，但不会自动写入新任务。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.recurringTasks)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ recurringTasks: value });
          }),
      );

    this.section(
      "定时任务",
      "选一篇笔记作为定时任务的存储页：每条定义以自己的 every 规则写在笔记的 task-forest 配置块里，到期时插件把任务行写回同一篇笔记。",
    );
    new Setting(containerEl)
      .setName("存储页面")
      .setDesc("留空即关闭。输入或选择一篇笔记；文件不存在时会在第一次保存时自动创建。")
      .addText((input) => {
        input
          .setPlaceholder("Task Forest/定时任务.md")
          .setValue(this.plugin.settings.scheduleFile)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ scheduleFile: value.trim() });
          });
        new FileSuggest(this.app, input.inputEl, (path) => {
          input.setValue(path);
          void this.plugin
            .updateSettings({ scheduleFile: path })
            .then(() => this.plugin.materialiseSchedules(true));
        });
      });
    new Setting(containerEl)
      .setName("管理定时任务")
      .setDesc("创建、编辑、删除定时任务，或立即生成到期任务。")
      .addButton((button) =>
        button
          .setButtonText("打开管理面板")
          .setCta()
          .onClick(() => this.plugin.openScheduleManager()),
      );

    this.section(
      "扫描范围",
      "包含与排除可以同时使用：“仅包含”设置后只扫描这些文件夹；排除始终优先。包含列表留空时扫描整个库。",
    );
    this.folderEditor({
      key: "includedFolders",
      title: "仅包含这些文件夹",
      description: "留空 = 扫描全库；添加后只读取这些文件夹及其子文件夹。",
      placeholder: "输入或选择要包含的文件夹…",
      emptyText: "未指定，当前扫描全库",
      icon: "folder",
      removeVerb: "不再包含",
    });
    this.folderEditor({
      key: "excludedFolders",
      title: "排除这些文件夹",
      description: "无论是否在包含列表中，这些文件夹都会被跳过。",
      placeholder: "输入或选择要排除的文件夹…",
      emptyText: "未排除任何文件夹",
      icon: "folder-x",
      removeVerb: "不再排除",
    });
    new Setting(containerEl)
      .setName("重新扫描任务")
      .setDesc("修改标记、包含或排除文件夹后，通常会自动重新扫描。")
      .addButton((button) =>
        button.setButtonText("立即扫描").onClick(async () => {
          await this.plugin.rescan();
          new Notice("任务树：扫描完成");
          this.display();
        }),
      );

    this.section(
      "归档隐藏",
      "完成或取消的任务会在保留时间结束后从视图中隐藏。依据行尾更新时间；如果任务里存在 ✅ / ❌ 日期，会作为兜底。",
    );
    new Setting(containerEl)
      .setName("隐藏超过保留期的已结束任务")
      .setDesc("只影响任务树显示，不会删除或修改笔记。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.hideArchived)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ hideArchived: value });
            this.display();
          }),
      );
    new Setting(containerEl)
      .setName("保留天数")
      .setDesc("完成或取消后多少天仍显示在任务树中（1 - 3650）。")
      .addText((input) => {
        input.inputEl.type = "number";
        input.inputEl.min = "1";
        input.inputEl.max = "3650";
        input
          .setValue(String(this.plugin.settings.archiveAfterDays))
          .setDisabled(!this.plugin.settings.hideArchived)
          .onChange(async (value) => {
            const parsed = Number(value);
            if (!Number.isFinite(parsed) || parsed < 1) return;
            await this.plugin.updateSettings({
              archiveAfterDays: Math.min(3650, Math.round(parsed)),
            });
          });
      });
    new Setting(containerEl)
      .setName("同时隐藏没有更新时间的已结束任务")
      .setDesc("旧任务可能没有行尾时间戳；开启后它们也会被隐藏。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.hideUntimedArchived)
          .setDisabled(!this.plugin.settings.hideArchived)
          .onChange(async (value) => {
            await this.plugin.updateSettings({
              hideUntimedArchived: value,
            });
          }),
      );

    this.section(
      "人物与链接",
      "任务里的 @名字 会自动识别人物，并按人物分组；把 [[双链]] 也当作人物可以让使用笔记链接的库同样获得人物视图。",
    );
    new Setting(containerEl)
      .setName("将 [[双链]] 识别为人物")
      .setDesc("默认关闭，避免把普通笔记链接当成人名。")
      .addToggle((toggle) =>
        toggle
          .setValue(this.plugin.settings.wikilinksAsPeople)
          .onChange(async (value) => {
            await this.plugin.updateSettings({ wikilinksAsPeople: value });
            this.plugin.scheduleRescan(200);
          }),
      );

    this.section("高级");
    new Setting(containerEl)
      .setName("重置全部设置")
      .setDesc("恢复默认值，不会修改笔记内容。")
      .addButton((button) =>
        button
          .setClass("mod-warning")
          .setButtonText("重置设置")
          .onClick(() => {
            new ResetSettingsModal(this.app, () => {
              void this.resetSettings();
            }).open();
          }),
      );
    const footer = el("p", "tf-settings-footer", containerEl);
    text(
      footer,
      "任务树只读取 Markdown 文本；所有状态修改都会直接写回原笔记，写入前会核对原行是否仍然一致。",
    );
  }

  private section(title: string, description?: string): void {
    new Setting(this.containerEl).setName(title).setHeading();
    if (description) {
      const note = el("p", "tf-settings-section-desc", this.containerEl);
      text(note, description);
    }
  }

  private folderEditor(options: FolderEditorOptions): void {
    const block = el("div", "tf-settings-folder-block", this.containerEl);
    const title = el("div", "tf-folder-editor-title", block);
    text(title, options.title);
    const hint = el("div", "tf-folder-editor-hint", block);
    text(hint, options.description);
    const chips = el("div", "tf-folder-chips", block);
    this.renderFolderChips(chips, options);

    const addRow = el("div", "tf-folder-add", block);
    const input = el("input", "tf-input", addRow);
    input.type = "text";
    input.placeholder = options.placeholder;
    const add = async (): Promise<void> => {
      const folder = normaliseFolder(input.value);
      if (!folder) return;
      await this.addFolder(options, folder);
      this.renderFolderChips(chips, options);
      input.value = "";
    };
    new FolderSuggest(this.app, input, (folder) => {
      void (async () => {
        await this.addFolder(options, folder);
        this.renderFolderChips(chips, options);
        input.value = "";
      })();
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        void add();
      }
    });
    const addButton = el("button", "tf-btn tf-btn--small", addRow);
    addButton.type = "button";
    text(addButton, "添加");
    addButton.addEventListener("click", () => {
      void add();
    });
  }

  private renderFolderChips(
    container: HTMLElement,
    options: FolderEditorOptions,
  ): void {
    clear(container);
    const folders = this.plugin.settings[options.key];
    if (folders.length === 0) {
      const empty = el("span", "tf-manage-empty", container);
      text(empty, options.emptyText);
      return;
    }
    for (const folder of folders) {
      const chip = el("div", "tf-folder-chip", container);
      const folderIcon = el("span", "tf-folder-chip-icon", chip);
      setIcon(folderIcon, options.icon);
      text(chip, folder);
      const remove = el("button", "tf-folder-chip-remove", chip);
      remove.type = "button";
      remove.title = `${options.removeVerb} ${folder}`;
      setIcon(remove, "x");
      remove.addEventListener("click", () => {
        void (async () => {
          if (options.key === "includedFolders") {
            await this.plugin.updateSettings({
              includedFolders: this.plugin.settings.includedFolders.filter(
                (entry) => entry !== folder,
              ),
            });
          } else {
            await this.plugin.updateSettings({
              excludedFolders: this.plugin.settings.excludedFolders.filter(
                (entry) => entry !== folder,
              ),
            });
          }
          this.renderFolderChips(container, options);
          this.plugin.scheduleRescan(100);
        })();
      });
    }
  }

  private async addFolder(
    options: FolderEditorOptions,
    folder: string,
  ): Promise<void> {
    const normalised = normaliseFolder(folder);
    if (!normalised) return;
    const folders = this.plugin.settings[options.key];
    if (
      folders.some(
        (entry) => entry.toLowerCase() === normalised.toLowerCase(),
      )
    ) {
      new Notice("这个文件夹已经在列表里了");
      return;
    }
    const otherList =
      options.key === "includedFolders"
        ? this.plugin.settings.excludedFolders
        : this.plugin.settings.includedFolders;
    if (
      otherList.some(
        (entry) => entry.toLowerCase() === normalised.toLowerCase(),
      )
    ) {
      new Notice("该文件夹同时出现在包含和排除列表中；排除会优先生效");
    }
    if (options.key === "includedFolders") {
      await this.plugin.updateSettings({
        includedFolders: [...folders, normalised],
      });
    } else {
      await this.plugin.updateSettings({
        excludedFolders: [...folders, normalised],
      });
    }
    this.plugin.scheduleRescan(100);
  }

  private async resetSettings(): Promise<void> {
    const defaults: TaskForestSettings = {
      ...DEFAULT_SETTINGS,
      markers: normaliseMarkers({}),
      stamp: { ...DEFAULT_SETTINGS.stamp },
      excludedFolders: [...DEFAULT_SETTINGS.excludedFolders],
      includedFolders: [],
    };
    await this.plugin.updateSettings(defaults);
    await this.plugin.rescan();
    this.display();
    new Notice("任务树：设置已重置");
  }
}

