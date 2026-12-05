import { AbstractInputSuggest, App, TFolder } from "obsidian";
import { normaliseFolder } from "../utils";

/** Vault folder autocomplete used by settings and the in-view manage panel. */
export class FolderSuggest extends AbstractInputSuggest<TFolder> {
  constructor(
    app: App,
    inputEl: HTMLInputElement,
    private readonly onPick: (folder: string) => void,
  ) {
    super(app, inputEl);
    this.limit = 50;
  }

  getSuggestions(query: string): TFolder[] {
    const needle = query.trim().toLowerCase();
    return this.app.vault
      .getAllFolders(true)
      .filter((folder) => folder.path !== "/")
      .filter((folder) => {
        if (!needle) return true;
        return folder.path.toLowerCase().includes(needle);
      })
      .sort((a, b) =>
        a.path.localeCompare(b.path, "zh-Hans-CN", { numeric: true }),
      );
  }

  renderSuggestion(folder: TFolder, element: HTMLElement): void {
    element.addClass("tf-folder-suggestion");
    element.createSpan({ cls: "tf-folder-suggestion-path", text: folder.path });
    const count = folder.children.filter(
      (child) => "extension" in child,
    ).length;
    if (count > 0) {
      element.createSpan({
        cls: "tf-folder-suggestion-count",
        text: `${count}`,
      });
    }
  }

  selectSuggestion(folder: TFolder): void {
    const path = normaliseFolder(folder.path);
    if (path) this.onPick(path);
    this.close();
  }
}
