// The table of a collection's items, such as a list's: what the dialog (src/page/itemsDialog.ts) does to its rows, and how the editor knows that the items in
// the text are still the ones the dialog was opened with. The columns are the platform's; nothing here knows what a list is. No VS Code API and no page API.
import type { DesignerItem, DesignerItems, FormProperty } from "./designer";

// the editors the table has a field for. A column that can't be changed is shown, whatever its editor.
const CellEditors: ReadonlySet<string> = new Set(["text", "number"]);

/** Whether the dialog can show these items: it can't indent an item, and has no field for every editor. */
export function canShowTable({ columns, maxLevel }: DesignerItems): boolean {
    return maxLevel === 0 && columns.every(column => !isEditable(column) || CellEditors.has(column.editor));
}

export function isEditable(column: FormProperty): boolean {
    return !column.isReadOnly && column.editor !== "none";
}

const Break = /\r\n|\r|\n/g;
const Mark = "↵";

/** A value as a field of one line shows it: a line break is a mark. */
export function shown(value: string | null | undefined): string {
    return (value ?? "").replace(Break, Mark);
}

const hasBreak = (value: string | null | undefined): boolean => /[\r\n]/.test(value ?? "");

/**
 * The value of a cell once the user has changed its field to `text`: `was` is what the item was read with, `now` what the table has, each nothing for a value
 * that was never given. A field the user clears gives the item no value: an empty one stays only where it was read and not touched. A field put back to what
 * was read is the value as read, and a mark is a line break only where the value had one.
 */
export function cellValue(text: string, was: string | null | undefined, now: string | null | undefined): string | null {
    if (text === "") {
        return null;
    }
    if (typeof was === "string" && text === shown(was)) {
        return was;
    }
    return hasBreak(was) || hasBreak(now) ? text.replaceAll(Mark, "\n") : text;
}

/** A new item, which has no value yet. */
export const newItem = (): DesignerItem => ({ from: null, level: 0, values: {} });

/** The item with the field of a column changed to `text`; `read` are the items as the dialog was opened with them. */
export function withCell(item: DesignerItem, column: FormProperty, text: string, read: readonly DesignerItem[]): DesignerItem {
    const was = item.from === null ? undefined : read.find(other => other.from === item.from);
    return { ...item, values: { ...item.values, [column.name]: cellValue(text, was?.values[column.name], item.values[column.name]) } };
}

/** Whether an item shows nothing in any field the user can change. */
export function isBlank(item: DesignerItem, columns: readonly FormProperty[]): boolean {
    return columns.filter(isEditable).every(column => !item.values[column.name]);
}

/** The items with one moved up or down, or nothing when it is at that end already. */
export function moved(items: readonly DesignerItem[], at: number, by: 1 | -1): DesignerItem[] | undefined {
    const to = at + by;
    if (at < 0 || at >= items.length || to < 0 || to >= items.length) {
        return undefined;
    }
    const made = [...items];
    [made[at], made[to]] = [made[to], made[at]];
    return made;
}

/**
 * The rows and fields of a pasted text, as a worksheet copies its cells: a tab between two fields, a line end after a row, and quotes around a field that has
 * either, with a quote written twice. Empty lines at the end add no row. Quotes around anything else are the text's own.
 */
export function pasted(text: string): string[][] {
    // a quoted field reaches to a quote that isn't written twice and ends the field.
    const field = /"((?:[^"]|"")*)"(?=\t|\r|\n|$)/y;
    const plain = /[^\t\r\n]*/y;
    const rows: string[][] = [[]];
    let at = 0;
    const filled = (): string[][] => {
        while (rows.at(-1)?.every(one => one === "")) {
            rows.pop();
        }
        return rows;
    };
    for (;;) {
        field.lastIndex = at;
        const quoted = field.exec(text);
        const inside = quoted?.[1].replaceAll("\"\"", "\"");
        if (inside !== undefined && /[\t\r\n]/.test(inside)) {
            rows.at(-1)!.push(inside);
            at = field.lastIndex;
        } else {
            plain.lastIndex = at;
            rows.at(-1)!.push(plain.exec(text)![0]);
            at = plain.lastIndex;
        }
        if (at >= text.length) {
            return filled();
        }
        const isTab = text[at] === "\t";
        at += text.startsWith("\r\n", at) ? 2 : 1;
        if (!isTab) {
            if (at >= text.length) {
                return filled();
            }
            rows.push([]);
        }
    }
}

/**
 * The items with pasted rows, each a new item: after the one at `at`, or in its place when it shows nothing, and at the end for the row under the last item.
 * The fields fill the columns the user can change, from the first; a field without a column is left out.
 */
export function withPasted(items: readonly DesignerItem[], at: number, columns: readonly FormProperty[], rows: readonly (readonly string[])[]):
    { readonly items: DesignerItem[]; readonly last: number } {
    const fillable = columns.filter(isEditable);
    const made = rows.map((fields): DesignerItem => ({
        ...newItem(),
        values: Object.fromEntries(fillable.slice(0, fields.length).flatMap((column, index) => (fields[index] === "" ? [] : [[column.name, fields[index]]]))),
    }));
    const inPlace = at < items.length && isBlank(items[at], columns);
    const start = inPlace || at >= items.length ? Math.min(at, items.length) : at + 1;
    const all = [...items];
    all.splice(start, inPlace ? 1 : 0, ...made);
    return { items: all, last: start + made.length - 1 };
}

/**
 * The items with pasted fields written downwards from the one at `at`: in the column `column`, and in those the user can change to its right. Rows past the last
 * item are new items, a field without a column is left out, and an empty field clears its cell. `read` are the items as the dialog was opened with them.
 */
export function filledDown(items: readonly DesignerItem[], at: number, columns: readonly FormProperty[], column: number, rows: readonly (readonly string[])[],
    read: readonly DesignerItem[]): { readonly items: DesignerItem[]; readonly last: number } {
    const fillable = columns.filter(isEditable);
    const from = fillable.indexOf(columns[column]);
    const all = [...items];
    rows.forEach((fields, down) => {
        all[at + down] = fillable.slice(from, from + fields.length).reduce((item, one, index) => withCell(item, one, fields[index], read), all[at + down] ?? newItem());
    });
    return { items: all, last: at + rows.length - 1 };
}

const sameValues = (one: DesignerItem, other: DesignerItem): boolean => {
    const names = Object.keys(one.values);
    return names.length === Object.keys(other.values).length && names.every(name => name in other.values && one.values[name] === other.values[name]);
};

/** Whether two lists of items are the same: the same items of the document, in the same order, with the same values. */
export function sameItems(one: readonly DesignerItem[], other: readonly DesignerItem[]): boolean {
    return one.length === other.length && one.every((item, at) => item.from === other[at].from && item.level === other[at].level && sameValues(item, other[at]));
}

/** Whether the platform answers the same table now: the columns by their names, and the items. */
export function sameTable(one: DesignerItems, other: DesignerItems): boolean {
    return one.columns.map(column => column.name).join("\n") === other.columns.map(column => column.name).join("\n") && sameItems(one.rows, other.rows);
}

/** The rows as a worksheet copies cells, which this table and a worksheet take back. */
export function copied(items: readonly DesignerItem[], columns: readonly FormProperty[]): string {
    const field = (value: string): string => (/[\t\r\n]/.test(value) ? `"${value.replaceAll("\"", "\"\"")}"` : value);
    return items.map(item => columns.filter(isEditable).map(column => field(item.values[column.name] ?? "")).join("\t")).join("\n");
}
