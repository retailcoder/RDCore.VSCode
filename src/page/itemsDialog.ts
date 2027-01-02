// The dialog of a collection's items: a table drawn from the columns the platform lists, a row for each item and one under them that becomes an item when
// something is typed in it. What the rows become is src/designerItems.ts; what the document becomes is the platform's to say.
import type { DesignerItem, DesignerItems, PageStrings } from "../designer";
import { copied, filledDown, isEditable, moved, newItem, pasted, sameItems, shown, withCell, withPasted } from "../designerItems";
import { BarIcons } from "./barIcons";
import { commandBar } from "./commandBar";
import { el, format } from "./dom";

/** Sends the items; `answered` hears the refusal, or nothing, and says whether the dialog was there to show it. */
type Send = (items: readonly DesignerItem[], answered: (problem: string | null) => boolean) => void;

/** How far the user is with a dialog: what a page that VS Code makes again opens it with. */
export interface ItemsSoFar {
    readonly title: string;
    /** The items as the platform answered them when the dialog was first opened. */
    readonly was: DesignerItems;
    readonly rows: readonly DesignerItem[];
    /** The row the user is on, the one under the last item included, and the column. */
    readonly row: number;
    readonly column: number;
    /** The refusal that is shown, when one is. */
    readonly problem?: string;
}

/** A dialog that nothing has been done in yet. */
export const newDialog = (title: string, was: DesignerItems): ItemsSoFar => ({ title, was, rows: was.rows, row: 0, column: Math.max(0, was.columns.findIndex(isEditable)) });

/** A dialog that is open. */
export interface ItemsDialog {
    /** Resolves when the dialog is closed, by Cancel or by an OK that the platform took. */
    readonly closed: Promise<void>;
    /** Puts the keyboard on the cell the dialog was opened on. */
    focus(): void;
}

/**
 * Edits the items of a collection; `remember` hears how far the user is, and nothing once the dialog is closed. The caller gives it the keyboard.
 */
export function askItems(strings: PageStrings, from: ItemsSoFar, send: Send, remember: (now: ItemsSoFar | undefined) => void): ItemsDialog {
    const { title, was } = from;
    const { columns, rows: read, note } = was;
    let items = from.rows;
    let { row, column } = from;
    let busy = false;
    let isOpen = true;

    const body = el("tbody");
    const problem = el("p", { class: "refusal", role: "alert" }, from.problem ?? "");
    problem.hidden = from.problem === undefined;
    const button = (text: string, run: () => void, kind?: string): HTMLButtonElement => {
        const made = el("button", { type: "button", class: kind }, text);
        made.addEventListener("click", run);
        return made;
    };
    const bar = commandBar(strings.itemCommands, [
        { icon: BarIcons.moveUp, name: strings.moveUp, tooltip: strings.moveUpTip, keys: "Alt+ArrowUp", can: () => !busy && row > 0 && row < items.length, run: () => move(-1) },
        { icon: BarIcons.moveDown, name: strings.moveDown, tooltip: strings.moveDownTip, keys: "Alt+ArrowDown", can: () => !busy && row < items.length - 1, run: () => move(1) },
        { icon: BarIcons.delete, name: strings.deleteItem, tooltip: strings.deleteItemTip, keys: "Control+Delete", can: () => !busy && row < items.length, run: () => deleteRow() },
    ]);
    const ok = button(strings.ok, () => accept(), "primary");
    const cancel = button(strings.cancel, () => dialog.close());
    // after a refusal, what was typed can be taken elsewhere.
    const copy = button(strings.copyRows, () => void navigator.clipboard.writeText(copied(items, columns)));
    copy.hidden = from.problem === undefined;

    const about = el("p", {}, note ?? "");
    about.hidden = !note;
    const keys = el("p", { id: "items-keys" }, strings.itemKeys);
    keys.hidden = true;
    const head = el("thead", {}, el("tr", {}, el("th", { scope: "col", "aria-label": strings.itemNumber }, "#"),
        ...columns.map(one => el("th", { scope: "col", title: one.description || one.name }, one.name))));
    const dialog = el("dialog", { class: "items", "aria-label": title, "aria-describedby": "items-keys" },
        el("h2", {}, title),
        about,
        bar.element,
        el("div", { class: "scroll" }, el("table", {}, head, body)),
        problem,
        keys,
        el("div", { class: "buttons" }, copy, ok, cancel));

    const lines = (): HTMLElement[] => [...body.querySelectorAll<HTMLElement>("tr")];
    const inputs = (line: Element): HTMLInputElement[] => [...line.querySelectorAll<HTMLInputElement>("input")];

    // the number of a row, or the star of the one under the last item, and the names a screen reader has for its fields.
    const label = (line: Element, at: number): void => {
        const isNew = at === items.length;
        const number = line.querySelector("th")!;
        number.textContent = isNew ? "*" : String(at + 1);
        if (isNew) {
            number.setAttribute("aria-label", strings.newItem);
        } else {
            number.removeAttribute("aria-label");
        }
        inputs(line).forEach((input, index) => input.setAttribute("aria-label",
            isNew ? format(strings.newCell, columns[index].name) : format(strings.cellOf, columns[index].name, at + 1)));
    };

    const line = (at: number): HTMLElement => {
        const made = el("tr", {}, el("th", { scope: "row" }), ...columns.map((one, index) => {
            const input = el("input", { type: "text", spellcheck: "false", autocomplete: "off", inputmode: one.editor === "number" ? "decimal" : undefined });
            input.value = shown(items[at]?.values[one.name]);
            input.readOnly = !isEditable(one);
            input.addEventListener("focus", () => {
                [row, column] = [at, index];
                offer();
            });
            input.addEventListener("input", () => type(at, index, input.value));
            input.addEventListener("paste", event => paste(event, input, at, index));
            return el("td", {}, input);
        }));
        label(made, at);
        return made;
    };

    const draw = (): void => body.replaceChildren(...Array.from({ length: items.length + 1 }, (_, at) => line(at)));

    const keep = (): void => remember({ title, was, rows: items, row, column, problem: problem.hidden ? undefined : problem.textContent! });

    // what can be done where the user is, which is kept as they get there.
    const offer = (): void => {
        keep();
        bar.refresh();
    };

    const go = (at: number): void => {
        row = Math.max(0, Math.min(at, items.length));
        const input = inputs(lines()[row])[column];
        input.focus();
        input.select();
        input.scrollIntoView({ block: "nearest" });
        offer();
    };

    // the rows after a command, on the row it leaves the user on: the keyboard goes to its cell, unless the command was pressed on the bar.
    const show = (made: readonly DesignerItem[], at: number): void => {
        items = made;
        draw();
        if (bar.hasKeyboard()) {
            row = at;
            inputs(lines()[row])[column].scrollIntoView({ block: "nearest" });
            offer();
        } else {
            go(at);
        }
    };

    // the row under the last item becomes an item once something is typed in it.
    const type = (at: number, index: number, text: string): void => {
        const isNew = at === items.length;
        if (isNew) {
            items = [...items, newItem()];
        }
        items = items.map((item, other) => (other === at ? withCell(item, columns[index], text, read) : item));
        if (isNew) {
            label(lines()[at], at);
            body.append(line(items.length));
            offer();
        }
        keep();
    };

    // several rows or fields are the table's; a single field is the box's own.
    const paste = (event: ClipboardEvent, input: HTMLInputElement, at: number, index: number): void => {
        const text = event.clipboardData?.getData("text/plain") ?? "";
        if (input.readOnly || !/[\t\r\n]/.test(text)) {
            return;
        }
        event.preventDefault();
        const rows = pasted(text);
        if (rows.length === 0) {
            return;
        }
        if (rows.length > 1 || rows[0].length > 1) {
            // in the first column the rows are new items; in another, they fill what is there.
            const made = index === columns.findIndex(isEditable) ? withPasted(items, at, columns, rows) : filledDown(items, at, columns, index, rows, read);
            items = made.items;
            draw();
            go(made.last);
            return;
        }
        // one cell, with its line end: it goes into the box where the selection is, and a line break of its own stays one.
        const value = shown(rows[0][0]);
        const [from, to] = [input.selectionStart!, input.selectionEnd!];
        const whole = input.value.slice(0, from) + value + input.value.slice(to);
        type(at, index, whole);
        if (/[\r\n]/.test(rows[0][0])) {
            items = items.map((item, other) => (other === at ? { ...item, values: { ...item.values, [columns[index].name]: whole.replaceAll("↵", "\n") } } : item));
        }
        input.value = whole;
        keep();
        input.setSelectionRange(from + value.length, from + value.length);
    };

    const move = (by: 1 | -1): void => {
        const made = !busy && moved(items, row, by);
        if (made) {
            show(made, row + by);
        }
    };

    const deleteRow = (): void => {
        if (!busy && row < items.length) {
            show(items.filter((_, at) => at !== row), row);
        }
    };

    const wait = (on: boolean): void => {
        busy = on;
        ok.disabled = cancel.disabled = on;
        for (const line of lines()) {
            inputs(line).forEach((input, index) => (input.readOnly = on || !isEditable(columns[index])));
        }
        offer();
    };

    const accept = (): void => {
        if (busy) {
            return;
        }
        if (sameItems(read, items)) {
            dialog.close();
            return;
        }
        problem.hidden = true;
        wait(true);
        send(items, refused => {
            if (!isOpen) {
                return false;
            }
            wait(false);
            if (refused === null) {
                dialog.close();
            } else {
                problem.textContent = refused;
                problem.hidden = copy.hidden = false;
                go(row);
            }
            return true;
        });
    };

    dialog.addEventListener("keydown", event => {
        // the keys of the dialog are its own: none moves a control behind it.
        event.stopPropagation();
        const command = event.ctrlKey || event.metaKey;
        const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : undefined;
        const inCell = body.contains(event.target as Node);
        if (event.key === "Enter" && command) {
            event.preventDefault();
            accept();
        } else if (event.key === "Enter" && inCell) {
            event.preventDefault();
            go(row + 1);
        } else if (by && inCell && !command && !event.shiftKey) {
            event.preventDefault();
            if (event.altKey) {
                move(by);
            } else {
                go(row + by);
            }
        } else if (event.key === "Delete" && command && inCell) {
            event.preventDefault();
            deleteRow();
        }
    });
    // the answer of an OK is waited for: until then Escape closes nothing. The key itself is refused, as the browser lets a page refuse its closing only once,
    // and on the window, as the keyboard leaves a button that is disabled.
    const escape = (event: KeyboardEvent): void => {
        if (busy && event.key === "Escape") {
            event.preventDefault();
        }
    };
    window.addEventListener("keydown", escape, true);

    draw();
    document.body.append(dialog);
    const closed = new Promise<void>(resolve => dialog.addEventListener("close", () => {
        isOpen = false;
        window.removeEventListener("keydown", escape, true);
        dialog.remove();
        remember(undefined);
        resolve();
    }));
    offer();
    dialog.showModal();
    return {
        closed,
        focus: () => {
            column = from.column;
            go(from.row);
        },
    };
}
