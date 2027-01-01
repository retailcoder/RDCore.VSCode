// A bar of commands shown as icons, such as a dialog's on the rows of its table: each has its name for a screen reader and a tooltip with its key.
import { el, icon } from "./dom";

export interface Command {
    /** A path in a 16 by 16 box. */
    readonly icon: string;
    readonly name: string;
    /** The name and the key, in the user's language. */
    readonly tooltip: string;
    /** The key, as aria-keyshortcuts writes one. */
    readonly keys: string;
    run(): void;
}

export function commandButton({ icon: path, name, tooltip, keys, run }: Command): HTMLButtonElement {
    const button = el("button", { type: "button", "aria-label": name, "aria-keyshortcuts": keys, title: tooltip }, icon(path));
    button.addEventListener("click", run);
    return button;
}

export function commandBar(label: string, buttons: readonly HTMLButtonElement[]): HTMLElement {
    return el("div", { class: "commands", role: "toolbar", "aria-label": label }, ...buttons);
}
