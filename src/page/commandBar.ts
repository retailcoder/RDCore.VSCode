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
    /** Whether it can do anything now. */
    can(): boolean;
    /** Does it, or nothing when it can't; the keyboard stays on its button. */
    run(): void;
}

export interface CommandBar {
    readonly element: HTMLElement;
    /** Whether a button of the bar has the keyboard. */
    hasKeyboard(): boolean;
    /** Shows which commands can do something now. */
    refresh(): void;
}

export function commandBar(label: string, commands: readonly Command[]): CommandBar {
    const buttons = commands.map(({ icon: path, name, tooltip, keys, run }) => {
        const button = el("button", { type: "button", "aria-label": name, "aria-keyshortcuts": keys, title: tooltip }, icon(path));
        button.addEventListener("click", () => {
            button.focus();
            run();
        });
        button.addEventListener("blur", () => refresh());
        return button;
    });
    // a button that has the keyboard is disabled only once it loses it: else the next Space would go to whatever has the keyboard then.
    const refresh = (): void => buttons.forEach((button, index) => (button.disabled = !commands[index].can() && document.activeElement !== button));
    return {
        element: el("div", { class: "commands", role: "toolbar", "aria-label": label }, ...buttons),
        hasKeyboard: () => buttons.some(button => button === document.activeElement),
        refresh,
    };
}
