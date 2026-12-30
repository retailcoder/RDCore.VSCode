// The groups of the toolbox and of the property list, which fold. Which are folded is the editor's to keep: the page is told, and says what changes.
import { el, setAttributes } from "./dom";

export class Folds {
    private folded = new Set<string>();
    private enabled = false;

    constructor(private readonly changed: (group: string, folded: boolean) => void) {}

    enable(enabled: boolean): void {
        this.enabled = enabled;
    }

    /** The groups that are folded, as the editor has kept them; those on the page follow. */
    set(groups: readonly string[]): void {
        this.folded = new Set(groups);
        for (const group of document.querySelectorAll<HTMLElement>("[data-fold]")) {
            this.apply(group);
        }
    }

    /** A group of the toolbox or of the properties (its area), under its name; it folds where the page may fold. */
    group(area: "toolbox" | "properties", name: string, content: readonly HTMLElement[]): HTMLElement {
        const body = el("div", { class: "content" }, ...content);
        if (!this.enabled) {
            return el("div", { role: "group", "aria-label": name }, el("div", { class: "category" }, name), body);
        }

        const button = el("button", { type: "button", class: "category fold" }, name);
        const group = el("div", { role: "group", "aria-label": name }, button, body);
        group.dataset.fold = `${area}/${name}`;
        button.addEventListener("click", () => {
            const key = group.dataset.fold!;
            const folded = !this.folded.has(key);
            if (folded) {
                this.folded.add(key);
            } else {
                this.folded.delete(key);
            }
            this.apply(group);
            this.changed(key, folded);
        });
        this.apply(group);
        return group;
    }

    private apply(group: HTMLElement): void {
        const folded = this.folded.has(group.dataset.fold!);
        setAttributes(group.querySelector(".fold")!, { "aria-expanded": String(!folded) });
        group.querySelector<HTMLElement>(".content")!.hidden = folded;
    }
}
