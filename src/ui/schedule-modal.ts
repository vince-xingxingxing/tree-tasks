import { App, Modal, Notice, Setting } from "obsidian";
import type TaskForestPlugin from "../main";
import {
  newScheduleId,
  parseRule,
  type ScheduleDefinition,
} from "../schedule";
import { isoToday } from "../utils";
import { clear, el, text } from "./dom";

type Frequency = "day" | "week" | "month" | "year" | "weekday";

const FREQUENCY_LABELS: Record<Frequency, string> = {
  day: "每天",
  week: "每周",
  month: "每月",
  year: "每年",
  weekday: "每周固定星期",
};

const WEEKDAY_NAMES = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
];

const WEEKDAY_LABELS = [
  "周日",
  "周一",
  "周二",
  "周三",
  "周四",
  "周五",
  "周六",
];

function ruleFor(frequency: Frequency, interval: number, weekday: number): string {
  if (frequency === "weekday") return `every ${WEEKDAY_NAMES[weekday] ?? "monday"}`;
  const count = Math.min(99, Math.max(1, Math.round(interval || 1)));
  const unit = frequency === "day" ? "day" : `${frequency}`;
  return count === 1 ? `every ${unit}` : `every ${count} ${unit}s`;
}

function ruleSummary(rule: string): string {
  const parsed = parseRule(rule);
  if (!parsed) return rule;
  if (parsed.weekday !== undefined) return `每${WEEKDAY_LABELS[parsed.weekday]}`;
  const unitLabel =
    parsed.unit === "day"
      ? "天"
      : parsed.unit === "week"
        ? "周"
        : parsed.unit === "month"
          ? "月"
          : "年";
  return parsed.interval === 1 ? `每${unitLabel}` : `每 ${parsed.interval} ${unitLabel}`;
}

/** Create, edit and delete scheduled task definitions stored in a note. */
export class ScheduleModal extends Modal {
  private definitions: ScheduleDefinition[] = [];
  private editingId: string | null = null;

  private title = "";
  private frequency: Frequency = "day";
  private interval = 1;
  private weekday = 1;
  private start = isoToday();
  private tags = "";
  private people = "";

  private listEl: HTMLElement | null = null;
  private formEl: HTMLElement | null = null;

  constructor(
    app: App,
    private readonly plugin: TaskForestPlugin,
  ) {
    super(app);
  }

  onOpen(): void {
    this.modalEl.addClass("tf-schedule-modal");
    void this.refresh();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  private async refresh(): Promise<void> {
    this.definitions = await this.plugin.readSchedules();
    this.render();
  }

  private render(): void {
    const { contentEl } = this;
    clear(contentEl);

    const header = el("div", "tf-schedule-header", contentEl);
    const title = el("h2", "tf-schedule-title", header);
    text(title, "定时任务");

    const file = this.plugin.settings.scheduleFile;
    const storage = el("p", "tf-schedule-storage", contentEl);
    if (file) {
      text(storage, `存储页面：${file}`);
      const open = el("button", "tf-schedule-link", storage);
      open.type = "button";
      text(open, "打开");
      open.addEventListener("click", () => {
        void this.plugin.app.workspace.openLinkText(file, "", false);
        this.close();
      });
    } else {
      text(storage, "还没有选择存储页面。");
      const go = el("button", "tf-schedule-link", storage);
      go.type = "button";
      text(go, "去设置");
      go.addEventListener("click", () => {
        this.close();
        this.plugin.openSettings();
      });
    }

    this.listEl = el("div", "tf-schedule-list", contentEl);
    this.renderList();

    this.formEl = el("div", "tf-schedule-form", contentEl);
    this.renderForm();
  }

  private renderList(): void {
    if (!this.listEl) return;
    clear(this.listEl);
    if (this.definitions.length === 0) {
      const empty = el("p", "tf-schedule-empty", this.listEl);
      text(empty, "还没有定时任务。用下面的表单创建一条。");
      return;
    }
    for (const definition of this.definitions) {
      const row = el("div", "tf-schedule-row", this.listEl);
      const main = el("div", "tf-schedule-row-main", row);
      const name = el("div", "tf-schedule-row-title", main);
      text(name, definition.title);
      const meta = el("div", "tf-schedule-row-meta", main);
      const nextLabel = definition.next ? `下次 ${definition.next}` : "下次未定";
      text(meta, `${ruleSummary(definition.rule)} · ${nextLabel}`);
      if (definition.tags.length > 0) {
        text(meta, ` · #${definition.tags.join(" #")}`);
      }

      const actions = el("div", "tf-schedule-row-actions", row);
      const edit = el("button", "tf-schedule-action", actions);
      edit.type = "button";
      text(edit, "编辑");
      edit.addEventListener("click", () => this.edit(definition));

      const remove = el("button", "tf-schedule-action is-danger", actions);
      remove.type = "button";
      text(remove, "删除");
      remove.addEventListener("click", () => {
        void this.remove(definition);
      });
    }
  }

  private renderForm(): void {
    if (!this.formEl) return;
    clear(this.formEl);
    const heading = el("h3", "tf-schedule-form-title", this.formEl);
    text(heading, this.editingId ? "编辑定时任务" : "新建定时任务");

    new Setting(this.formEl).setName("标题").addText((input) => {
      input
        .setPlaceholder("浇花")
        .setValue(this.title)
        .onChange((value) => {
          this.title = value;
        });
    });

    new Setting(this.formEl).setName("频率").addDropdown((dropdown) => {
      for (const key of Object.keys(FREQUENCY_LABELS) as Frequency[]) {
        dropdown.addOption(key, FREQUENCY_LABELS[key]);
      }
      dropdown.setValue(this.frequency).onChange((value) => {
        this.frequency = value as Frequency;
        this.renderForm();
      });
    });

    if (this.frequency === "weekday") {
      new Setting(this.formEl).setName("星期").addDropdown((dropdown) => {
        WEEKDAY_LABELS.forEach((label, index) => {
          dropdown.addOption(String(index), label);
        });
        dropdown.setValue(String(this.weekday)).onChange((value) => {
          this.weekday = Number(value);
        });
      });
    } else {
      new Setting(this.formEl).setName("间隔").addText((input) => {
        input.inputEl.type = "number";
        input.inputEl.min = "1";
        input.inputEl.max = "99";
        input
          .setValue(String(this.interval))
          .onChange((value) => {
            this.interval = Number(value) || 1;
          });
      });
    }

    new Setting(this.formEl).setName("开始日期").addText((input) => {
      input.inputEl.type = "date";
      input.setValue(this.start).onChange((value) => {
        this.start = value || isoToday();
      });
    });

    new Setting(this.formEl)
      .setName("标签")
      .setDesc("空格或逗号分隔，可留空。")
      .addText((input) => {
        input.setPlaceholder("生活 家务").setValue(this.tags).onChange((value) => {
          this.tags = value;
        });
      });

    new Setting(this.formEl)
      .setName("人物")
      .setDesc("空格或逗号分隔，可留空。")
      .addText((input) => {
        input.setPlaceholder("张三").setValue(this.people).onChange((value) => {
          this.people = value;
        });
      });

    new Setting(this.formEl)
      .addButton((button) => {
        button
          .setButtonText(this.editingId ? "保存修改" : "创建任务")
          .setCta()
          .onClick(() => {
            void this.submit();
          });
      })
      .addButton((button) => {
        button.setButtonText(this.editingId ? "取消编辑" : "立即生成").onClick(() => {
          if (this.editingId) {
            this.resetForm();
            this.renderForm();
          } else {
            void this.generateNow();
          }
        });
      });
  }

  private edit(definition: ScheduleDefinition): void {
    this.editingId = definition.id;
    this.title = definition.title;
    this.start = definition.start;
    this.tags = definition.tags.join(" ");
    this.people = definition.people.join(" ");
    const parsed = parseRule(definition.rule);
    if (parsed?.weekday !== undefined) {
      this.frequency = "weekday";
      this.weekday = parsed.weekday;
    } else if (parsed) {
      this.frequency = parsed.unit;
      this.interval = parsed.interval;
    }
    this.renderForm();
  }

  private resetForm(): void {
    this.editingId = null;
    this.title = "";
    this.frequency = "day";
    this.interval = 1;
    this.weekday = 1;
    this.start = isoToday();
    this.tags = "";
    this.people = "";
  }

  private collectTags(value: string): string[] {
    return value
      .split(/[\s,，]+/u)
      .map((entry) => entry.replace(/^#+/u, "").trim())
      .filter(Boolean);
  }

  private async submit(): Promise<void> {
    const title = this.title.trim();
    if (!title) {
      new Notice("任务树：请填写标题");
      return;
    }
    const rule = ruleFor(this.frequency, this.interval, this.weekday);
    const tags = this.collectTags(this.tags);
    const people = this.collectTags(this.people);
    const start = this.start || isoToday();

    const editing = this.definitions.find((entry) => entry.id === this.editingId);
    if (editing) {
      const next = editing.start === start ? editing.next : start;
      this.definitions = this.definitions.map((entry) =>
        entry.id === editing.id
          ? { ...entry, title, rule, start, next, tags, people }
          : entry,
      );
    } else {
      this.definitions = [
        ...this.definitions,
        { id: newScheduleId(), title, rule, start, next: start, tags, people },
      ];
    }

    await this.plugin.saveSchedules(this.definitions);
    await this.plugin.materialiseSchedules(true);
    this.resetForm();
    await this.refresh();
  }

  private async remove(definition: ScheduleDefinition): Promise<void> {
    this.definitions = this.definitions.filter(
      (entry) => entry.id !== definition.id,
    );
    if (this.editingId === definition.id) this.resetForm();
    await this.plugin.saveSchedules(this.definitions);
    await this.refresh();
  }

  private async generateNow(): Promise<void> {
    await this.plugin.materialiseSchedules(true);
    await this.refresh();
  }
}
