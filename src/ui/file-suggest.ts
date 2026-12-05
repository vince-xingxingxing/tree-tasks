import { AbstractInputSuggest, App, TFile } from "obsidian";
import { normaliseFolder } from "../utils";

/** Vault note autocomplete used to pick the schedule page. */
export class FileSuggest extends AbstractInputSuggest<TFile> {
  constructor(
    app: App,
    inputEl: HTMLInputElement,
    private readonly onPick: (path: string) => void,
  ) {
    super(app, inputEl);
    this.limit = 50;
  }

  getSuggestions(query: string): TFile[] {
    const needle = query.trim().toLowerCase();
    return this.app.vault
      .getMarkdownFiles()
      .filter((file) => {
        if (!needle) return true;
        return file.path.toLowerCase().includes(needle);
      })
      .sort((a, b) =>
        a.path.localeCompare(b.path, "zh-Hans-CN", { numeric: true }),
      );
  }

  renderSuggestion(file: TFile, element: HTMLElement): void {
    element.addClass("tf-file-suggestion");
    element.createSpan({ cls: "tf-file-suggestion-path", text: file.path });
  }

  selectSuggestion(file: TFile): void {
    const path = normaliseFolder(file.path);
    if (path) this.onPick(path);
    this.close();
  }
}
