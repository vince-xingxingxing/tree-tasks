// @ts-nocheck
/**
 * Minimal in-memory Obsidian API used by the integration smoke test.
 * It mirrors only the surface Task Forest touches.
 */

export const notices: string[] = [];

export function setIcon(element, name) {
  if (!element) return;
  element.setAttribute("data-icon", String(name));
}

export class TFile {
  constructor(path) {
    this.path = path;
    this.name = path.split("/").pop() ?? path;
    this.basename = this.name.endsWith(".md")
      ? this.name.slice(0, -3)
      : this.name;
    this.extension = this.name.endsWith(".md") ? "md" : "";
  }
}

export class TFolder {
  constructor(path) {
    this.path = path;
    this.name = path.split("/").pop() ?? path;
    this.children = [];
  }
}

export class Notice {
  constructor(message) {
    notices.push(String(message));
  }
}

export class Component {
  registerEvent() {
    return {};
  }
}

export class ItemView extends Component {
  constructor(leaf) {
    super();
    this.leaf = leaf;
    this.app = leaf.app;
    this.contentEl = document.createElement("div");
    document.body.appendChild(this.contentEl);
  }
}

export class MarkdownView {
  getViewType() {
    return "markdown";
  }

  constructor(leaf) {
    this.leaf = leaf;
    this.app = leaf.app;
    this.file = leaf.file ?? null;
    this.editor = {
      cursor: { line: 0, ch: 0 },
      setCursor: (position) => {
        this.editor.cursor = position;
      },
      scrollIntoView: () => undefined,
      focus: () => undefined,
    };
  }
}

export class Menu {
  addItem(callback) {
    const item = {
      setTitle: () => item,
      setIcon: () => item,
      setChecked: () => item,
      setDisabled: () => item,
      onClick: (handler) => {
        item.handler = handler;
        return item;
      },
    };
    callback(item);
    return this;
  }

  addSeparator() {
    return this;
  }

  showAtMouseEvent() {
    return this;
  }
}

export class Modal {
  constructor(app) {
    this.app = app;
    this.contentEl = document.createElement("div");
  }

  open() {
    return this;
  }

  close() {
    return this;
  }
}

export class PluginSettingTab {
  constructor(app, plugin) {
    this.app = app;
    this.plugin = plugin;
    this.containerEl = document.createElement("div");
  }
}

export class Setting {
  constructor(containerEl) {
    this.containerEl = containerEl;
    this.settingEl = document.createElement("div");
    containerEl?.appendChild?.(this.settingEl);
  }

  setName(name) {
    const element = document.createElement("div");
    element.className = "setting-item-name";
    element.textContent = String(name);
    this.settingEl.appendChild(element);
    return this;
  }

  setDesc(description) {
    const element = document.createElement("div");
    element.className = "setting-item-description";
    element.textContent = String(description);
    this.settingEl.appendChild(element);
    return this;
  }

  setHeading() {
    this.settingEl.className = "setting-item-heading";
    return this;
  }

  addToggle() {
    return this;
  }

  addText() {
    return this;
  }

  addDropdown() {
    return this;
  }

  addButton() {
    return this;
  }

  addColorPicker(callback) {
    const component = {
      setValue() {
        return component;
      },
      setDisabled() {
        return component;
      },
      onChange() {
        return component;
      },
      getValue() {
        return "#e8f2ff";
      },
    };
    callback(component);
    return this;
  }

  addSlider(callback) {
    const component = {
      setLimits() {
        return component;
      },
      setValue() {
        return component;
      },
      setDynamicTooltip() {
        return component;
      },
      setDisabled() {
        return component;
      },
      onChange() {
        return component;
      },
    };
    callback(component);
    return this;
  }
}

export class AbstractInputSuggest {
  constructor(app, input) {
    this.app = app;
    this.input = input;
  }

  close() {
    return this;
  }
}

export class WorkspaceLeaf {
  constructor(app) {
    this.app = app;
    this.view = null;
    this.file = null;
    this.pinned = false;
  }

  async setViewState(state) {
    const creator = this.app.workspace.viewCreators.get(state.type);
    if (!creator) throw new Error(`No view registered for ${state.type}`);
    this.view = creator(this);
    if (state.active) this.app.workspace.activeLeaf = this;
    await this.view.onOpen?.();
  }

  async openFile(file) {
    this.file = file;
    this.view = new MarkdownView(this);
  }

  setPinned(value) {
    this.pinned = value;
  }
}

export class Workspace {
  constructor(app) {
    this.app = app;
    this.leaves = [];
    this.activeLeaf = null;
    this.viewCreators = new Map();
    this.handlers = new Map();
  }

  onLayoutReady(callback) {
    setTimeout(callback, 0);
  }

  on(event, callback) {
    const list = this.handlers.get(event) ?? [];
    list.push(callback);
    this.handlers.set(event, list);
    return { event, callback };
  }

  trigger(event, ...args) {
    for (const callback of this.handlers.get(event) ?? []) callback(...args);
  }

  getLeavesOfType(type) {
    return this.leaves.filter(
      (leaf) => leaf.view?.getViewType?.() === type,
    );
  }

  getLeaf() {
    const leaf = new WorkspaceLeaf(this.app);
    this.leaves.push(leaf);
    return leaf;
  }

  revealLeaf(leaf) {
    this.activeLeaf = leaf;
  }

  getActiveFile() {
    return this.activeLeaf?.file ?? null;
  }

  getActiveViewOfType(type) {
    const view = this.activeLeaf?.view;
    return view instanceof type ? view : null;
  }

  async openLinkText() {
    return undefined;
  }
}

export class Vault {
  constructor() {
    this.files = new Map();
    this.handlers = new Map();
    this.configDir = ".obsidian";
  }

  getMarkdownFiles() {
    return [...this.files.keys()].map((path) => new TFile(path));
  }

  getAbstractFileByPath(path) {
    if (this.files.has(path)) return new TFile(path);
    if ([...this.files.keys()].some((entry) => entry.startsWith(`${path}/`))) {
      return new TFolder(path);
    }
    return null;
  }

  async cachedRead(file) {
    return this.files.get(file.path) ?? "";
  }

  async read(file) {
    return this.files.get(file.path) ?? "";
  }

  async modify(file, content) {
    this.files.set(file.path, content);
    this.trigger("modify", file);
  }

  on(event, callback) {
    const list = this.handlers.get(event) ?? [];
    list.push(callback);
    this.handlers.set(event, list);
    return { event, callback };
  }

  offref(ref) {
    const list = this.handlers.get(ref?.event);
    if (!list) return;
    this.handlers.set(
      ref.event,
      list.filter((entry) => entry !== ref.callback),
    );
  }

  trigger(event, ...args) {
    for (const callback of this.handlers.get(event) ?? []) callback(...args);
  }

  getAllFolders(includeRoot = false) {
    const paths = new Set();
    for (const path of this.files.keys()) {
      const parts = path.split("/");
      parts.pop();
      let current = "";
      for (const part of parts) {
        current = current ? `${current}/${part}` : part;
        paths.add(current);
      }
    }
    if (includeRoot) paths.add("/");
    return [...paths].map((path) => new TFolder(path));
  }
}

export class App {
  constructor() {
    this.vault = new Vault();
    this.workspace = new Workspace(this);
    this.commands = [];
    this.setting = undefined;
  }
}

export class Plugin extends Component {
  constructor(app, manifest) {
    super();
    this.app = app;
    this.manifest = manifest;
    this.__data = null;
    this.settingTab = null;
  }

  async loadData() {
    return this.__data;
  }

  async saveData(data) {
    this.__data = data;
  }

  registerView(type, creator) {
    this.app.workspace.viewCreators.set(type, creator);
  }

  addRibbonIcon() {
    return document.createElement("div");
  }

  addCommand(command) {
    this.app.commands.push(command);
  }

  addSettingTab(tab) {
    this.settingTab = tab;
  }
}

export function createApp(files) {
  const app = new App();
  for (const [path, content] of Object.entries(files)) {
    app.vault.files.set(path, content);
  }
  return app;
}

export function contentOf(app, path) {
  return app.vault.files.get(path) ?? "";
}

export function resetNotices() {
  notices.length = 0;
}
