// The list of the selection's properties, by category or by name, with the description of the one that has the focus. On a platform that edits, each value has
// its editor; what the value may be is the platform's to say.
import { type ControlId, type DesignerItems, type FormFont, type FormProperty, type PageStrings, type PropertiesResult, NameProperty, keyOf } from "../designer";
import { canShowTable } from "../designerItems";
import { ComboBox } from "./comboBox";
import { byName, el, format, setAttributes } from "./dom";
import type { Folds } from "./folds";
import { askFont } from "./fontDialog";
import { Kept, keep, say } from "./keep";
import { sides } from "./sides";
import { picker, showColor, swatch } from "./swatch";

type SetProperty = (controls: readonly ControlId[], property: string, value: string | null, font?: FormFont) => void;
type Rename = (control: ControlId | null, newName: string) => void;

/** Opens the dialog of a collection's items; resolves when it is closed. */
type EditItems = (controls: readonly ControlId[], property: string, was: DesignerItems) => Promise<void>;
/** Has the user choose the file of a picture. */
type Browse = (controls: readonly ControlId[], property: string) => void;

// the editors the list knows: a value of another, which a later platform names, can't be changed here.
const Editors: ReadonlySet<string> = new Set(["text", "number", "yesNo", "choice", "color", "font", "sides", "picture", "items"]);

/** The name before every other property, in the one list and in its category, as in the VBE and VB6. */
const nameFirst = (a: FormProperty, b: FormProperty): number => Number(b.name === NameProperty) - Number(a.name === NameProperty);

/** A property's row, which stays on the page for as long as it is the same kind of row: what the platform says of it is put into it. */
interface Row {
    readonly element: HTMLElement;
    update(property: FormProperty): void;
}

export class PropertyList {
    private readonly rows = el("div", { class: "rows" });
    private readonly description = el("div", { class: "description", id: "property-description" });
    readonly element = el("section", { class: "properties" }, this.rows, this.description);
    private canEdit = false;
    private canCode = false;
    private last: { controls: readonly ControlId[]; result: PropertiesResult } | undefined;
    // the field whose text the user is changing, or whose list or picker is open: the list of properties is not made again under it.
    private typing: HTMLElement | undefined;
    // whether it waits to be made again: making it for nothing would take away what the user is pressing as they leave the field.
    private isDue = false;
    private byCategory = true;
    private held = false;
    // what is on the page, which the next answer changes in place: the rows, the categories' groups, and the platform's sentence.
    private readonly kept = new Kept<Row>();
    private readonly groups = new Kept<HTMLElement>();
    private readonly problem = el("p", { role: "status" });

    constructor(private readonly strings: PageStrings, private readonly set: SetProperty, private readonly rename: Rename, private readonly folds: Folds,
        private readonly editItems: EditItems, private readonly browse: Browse) {
        this.rows.addEventListener("focusin", event => this.describe(event.target));
        this.rows.addEventListener("click", event => this.describe(event.target));
        this.rows.addEventListener("input", event => (this.typing = event.target as HTMLElement));
        this.rows.addEventListener("change", () => (this.typing = undefined));
        this.rows.addEventListener("focusout", event => {
            // a window that loses the keyboard, to another one or to a picker, leaves the field its focus.
            if (this.typing && document.activeElement !== event.target) {
                this.letGo();
            }
        });
    }

    // what came meanwhile is drawn, once the focus is where it goes.
    private letGo(): void {
        this.typing = undefined;
        setTimeout(() => this.isDue && this.draw());
    }

    enable(canEdit: boolean, canCode: boolean): void {
        this.canEdit = canEdit;
        this.canCode = canCode;
        this.draw();
    }

    /** Shows the properties in their categories, or all by name. */
    group(byCategory: boolean): void {
        if (this.byCategory !== byCategory) {
            this.byCategory = byCategory;
            this.rows.scrollTop = 0;
            this.draw();
        }
    }

    /** Takes no typing until it is let go: the page is about to go, and what is typed in it with it. */
    hold(held: boolean): void {
        this.held = held;
        for (const field of this.rows.querySelectorAll<HTMLInputElement>("input")) {
            // a picker has no such thing as reading only.
            if (field.type === "color") {
                field.disabled = held;
            } else {
                field.readOnly = held;
            }
        }
    }

    /** The property the user is on. */
    nameAt(target: EventTarget | null): string | undefined {
        return (target as HTMLElement | null)?.closest<HTMLElement>(".property")?.dataset.name;
    }

    /** Puts the user on a property, when it is there. */
    goTo(name: string): boolean {
        const row = this.rowOf(name);
        if (row) {
            const field = this.fieldOf(row);
            field.focus();
            if (field instanceof HTMLInputElement) {
                field.select();
            }
        }
        return row !== undefined;
    }

    private rowOf(name: string): HTMLElement | undefined {
        return [...this.rows.querySelectorAll<HTMLElement>(".property")].find(row => row.dataset.name === name);
    }

    private fieldOf(row: HTMLElement): HTMLElement {
        return row.querySelector<HTMLElement>("input[type=\"text\"], select, button.more, button.side-switch") ?? row;
    }

    /** Whether the user has typed in a field what isn't sent yet. */
    get isTyping(): boolean {
        return this.typing !== undefined;
    }

    show(controls: readonly ControlId[], result: PropertiesResult): void {
        if (this.last?.controls.map(keyOf).join("\n") !== controls.map(keyOf).join("\n")) {
            this.typing = undefined;
        }
        this.last = { controls, result };
        this.draw();
    }

    private draw(): void {
        this.isDue = this.typing !== undefined;
        if (!this.last || this.typing) {
            return;
        }

        const { controls, result: { properties, problem } } = this.last;

        const inRows = this.rows.contains(document.activeElement) ? document.activeElement as HTMLElement : undefined;
        const focused = inRows && this.nameAt(inRows);
        const focusedGroup = inRows?.matches(".fold") ? inRows.closest<HTMLElement>("[data-fold]")?.dataset.fold : undefined;
        const { scrollTop } = this.rows;
        const old = inRows instanceof HTMLInputElement ? inRows : undefined;
        const onSwatch = old?.type === "color";
        const oldText = old?.value;
        const [start, end] = [old?.selectionStart, old?.selectionEnd];

        // another selection's row, or one of another kind, is another row.
        const selection = controls.map(keyOf).join("\n");
        const take = this.kept.draw();
        const rowOf = (property: FormProperty): HTMLElement => {
            const kind = this.kindOf(controls, property);
            const row = take([selection, property.name, kind].join("\n"), () => this.row(controls, property, kind));
            row.update(property);
            return row.element;
        };
        // the categories are in the platform's order; the order of the names is the editor's.
        const group = this.groups.draw();
        const list = this.byCategory
            ? [...Map.groupBy(properties, property => property.category)].map(([category, ones]) => {
                const made = group(category, () => this.folds.group("properties", category, []));
                keep(made.querySelector(".content")!, ones.toSorted(nameFirst).map(rowOf));
                return made;
            })
            : properties.toSorted((a, b) => nameFirst(a, b) || byName(a, b)).map(rowOf);
        say(this.problem, problem ?? "");
        keep(this.rows, problem ? [this.problem, ...list] : list);
        this.rows.scrollTop = scrollTop;
        const again = focused === undefined ? undefined : this.rowOf(focused);
        this.description.textContent = again?.dataset.description ?? "";
        // the element the user is on keeps the keyboard while it is in the list; else its row's field takes it.
        const stays = inRows !== undefined && this.rows.contains(inRows);
        const field = stays ? inRows : again && ((onSwatch && again.querySelector<HTMLElement>("input[type=\"color\"]")) || this.fieldOf(again));
        if (field && document.activeElement !== field) {
            field.focus();
        }
        if (!stays && focusedGroup !== undefined) {
            [...this.rows.querySelectorAll<HTMLElement>("[data-fold]")].find(group => group.dataset.fold === focusedGroup)?.querySelector<HTMLElement>(".fold")?.focus();
        }
        if (field instanceof HTMLInputElement && field.type === "text") {
            // where the user is in the same text stays, so that what they type next goes where they put it.
            if (oldText !== field.value) {
                field.select();
            } else if (field !== old) {
                field.setSelectionRange(start!, end!);
            }
        }
    }

    // rows of one kind are made of the same elements, and differ only in what these say.
    private kindOf(controls: readonly ControlId[], property: FormProperty): "rename" | "read" | "font" | "items" | "sides" | "picture" | "text" | "select" | "combo" {
        if (this.canCode && controls.length <= 1 && property.name === NameProperty) {
            return "rename";
        }
        const { choices, editor } = property;
        // a font is changed by its dialog, on a platform that edits one.
        if (!this.canEdit || property.isReadOnly || !Editors.has(editor) || (editor === "font" && !this.canCode)) {
            return "read";
        }
        if (editor === "items") {
            return property.items && canShowTable(property.items) ? "items" : "read";
        }
        if (editor === "font" || editor === "sides" || editor === "picture") {
            return editor as "font" | "sides" | "picture";
        }
        return choices.length === 0 ? "text" : editor === "choice" || editor === "yesNo" ? "select" : "combo";
    }

    private row(controls: readonly ControlId[], first: FormProperty, kind: ReturnType<PropertyList["kindOf"]>): Row {
        const { name } = first;
        // the name is shown as "(Name)", as in the VBE and VB6; the parentheses are for the eye, and it is still Name to a screen reader and to everything else.
        const isName = name === NameProperty;
        const shown = isName ? [el("span", { "aria-hidden": "true" }, "("), name, el("span", { "aria-hidden": "true" }, ")")] : [name];
        const element = el("div", { class: "property" }, el("span", { class: "name", title: isName ? `(${name})` : name }, ...shown));
        element.dataset.name = name;
        const mark = (property: FormProperty): void => {
            element.classList.toggle("changed", !property.isDefault);
            element.dataset.description = property.description;
        };
        const valueText = el("span", { class: "value" });
        const showValue = (property: FormProperty): void => {
            const shown = property.display ?? property.value;
            setAttributes(valueText, { title: shown ?? undefined });
            if (shown !== null) {
                say(valueText, shown);
            } else if (!valueText.querySelector("em")) {
                valueText.replaceChildren(el("em", {}, this.strings.severalValues));
            }
        };

        if (kind === "read") {
            let square: HTMLElement | undefined;
            let squared: string | null = null;
            element.append(valueText);
            element.tabIndex = 0;
            element.setAttribute("aria-describedby", "property-description");
            return {
                element,
                update: property => {
                    mark(property);
                    showValue(property);
                    const color = property.editor === "color" ? property.value : null;
                    if (color !== squared) {
                        square?.remove();
                        squared = color;
                        square = color === null ? undefined : swatch(color, format(this.strings.colorOf, color));
                        if (square) {
                            element.insertBefore(square, valueText);
                        }
                    }
                },
            };
        }

        // a picture has no default to go back to: it is there or not, and an empty path takes it away.
        const isPicture = kind === "picture";
        const resetLabel = format(isPicture ? this.strings.removePicture : this.strings.reset, name);
        const reset = el("button", { type: "button", class: "reset", "aria-label": resetLabel, title: resetLabel }, isPicture ? "✕" : "↺");
        reset.addEventListener("click", () => this.set(controls, name, isPicture ? "" : null));
        const showReset = (property: FormProperty): void => {
            if (property.isDefault) {
                reset.remove();
            } else if (!element.contains(reset)) {
                element.append(reset);
            }
        };

        if (kind === "font") {
            let font: FormFont | null = null;
            const label = format(this.strings.changeFont, name);
            const more = el("button", { type: "button", class: "more", "aria-label": label, "aria-describedby": "property-description", title: label }, "…");
            more.addEventListener("click", async () => {
                const chosen = await askFont(this.strings, name, font);
                if (chosen) {
                    this.set(controls, name, null, chosen);
                }
            });
            element.append(valueText, more);
            return {
                element,
                update: property => {
                    mark(property);
                    showValue(property);
                    font = property.font ?? null;
                    showReset(property);
                },
            };
        }

        if (kind === "items") {
            let items: DesignerItems;
            const label = format(this.strings.editItems, name);
            const more = el("button", { type: "button", class: "more", "aria-label": label, "aria-describedby": "property-description", title: label }, "…");
            more.addEventListener("click", async () => {
                await this.editItems(controls, name, items);
                // the keyboard goes back to the button, or to the one that took its row's place meanwhile.
                if (this.rows.contains(more)) {
                    more.focus();
                } else {
                    this.goTo(name);
                }
            });
            element.append(valueText, more);
            return {
                element,
                update: property => {
                    mark(property);
                    showValue(property);
                    items = property.items!;
                    showReset(property);
                },
            };
        }

        if (kind === "sides") {
            const switches = sides(name, value => this.set(controls, name, value));
            element.append(switches.element);
            return {
                element,
                update: property => {
                    mark(property);
                    switches.show(property);
                    showReset(property);
                },
            };
        }

        if (kind === "picture") {
            const field = this.field("text", name, value => this.set(controls, name, value));
            setAttributes(field.input, { "aria-label": name, "aria-describedby": "property-description" });
            const label = format(this.strings.choosePicture, name);
            const more = el("button", { type: "button", class: "more", "aria-label": label, "aria-describedby": "property-description", title: label }, "…");
            more.addEventListener("click", () => this.browse(controls, name));
            element.append(field.element);
            // in a path, the key is the text's; a picture the form holds itself has no text.
            element.addEventListener("keydown", event => {
                const { target } = event;
                if (event.key === "Delete" && element.contains(reset) && !(target instanceof HTMLInputElement && target.value !== "")) {
                    event.preventDefault();
                    this.set(controls, name, "");
                }
            });
            return {
                element,
                update: property => {
                    mark(property);
                    // what the platform says of a picture the form holds is no path to type in.
                    field.show({ ...property, display: null });
                    if (property.value !== null) {
                        setAttributes(field.input, { placeholder: property.display ?? undefined });
                    }
                    if (!property.pictureFiles) {
                        more.remove();
                    } else if (!element.contains(more)) {
                        field.element.after(more);
                    }
                    showReset(property);
                },
            };
        }

        const set = (value: string): void => {
            if (kind !== "rename") {
                this.set(controls, name, value);
            } else {
                this.rename(controls[0] ?? null, value);
            }
        };
        const field = this.field(kind === "rename" ? "text" : kind, name, set);
        field.input.setAttribute("aria-label", name);
        field.input.setAttribute("aria-describedby", "property-description");
        element.append(field.element);
        let square: HTMLInputElement | undefined;
        return {
            element,
            update: property => {
                mark(property);
                const color = property.editor === "color" ? property.value : null;
                if (color === null) {
                    square?.remove();
                    square = undefined;
                } else {
                    const label = format(this.strings.pickColor, name, color);
                    if (square) {
                        showColor(square, color, label);
                    } else {
                        const made: HTMLInputElement = picker(color, label, () => (this.typing = made), chosen => this.done(made, set, chosen));
                        made.setAttribute("aria-describedby", "property-description");
                        element.insertBefore(square = made, field.element);
                    }
                    square.disabled = this.held;
                }
                field.show(property);
                if (kind !== "rename") {
                    showReset(property);
                }
            },
        };
    }

    // a list or a picker is closed, with a value to set or not; a field that is no longer the user's, as another control was selected meanwhile, sets nothing.
    private done(field: HTMLElement, set: (value: string) => void, value: string | undefined): void {
        if (this.typing !== field) {
            return;
        }
        if (value === undefined) {
            this.letGo();
        } else {
            this.typing = undefined;
            set(value);
        }
    }

    // the editor of a row's value: what takes the keyboard, what stands in the row, and what puts a property's value into it.
    private field(kind: "text" | "select" | "combo", name: string, set: (value: string) => void):
        { input: HTMLElement; element: HTMLElement; show(property: FormProperty): void } {
        if (kind === "select") {
            const select = el("select");
            let listed: string | undefined;
            select.addEventListener("change", () => set(select.value));
            return {
                input: select,
                element: select,
                show: ({ choices, value }) => {
                    // a value the platform doesn't list, as one written by hand, shows as it is, and several values as none.
                    const all = value !== null && !choices.some(choice => choice.value === value) ? [{ value, label: value }, ...choices] : choices;
                    const next = JSON.stringify(all.map(choice => [choice.value, choice.label]));
                    if (next !== listed) {
                        listed = next;
                        select.replaceChildren(...all.map(choice => new Option(choice.label, choice.value)));
                    }
                    if (value === null) {
                        select.selectedIndex = -1;
                    } else {
                        select.value = value;
                    }
                },
            };
        }

        const combo: ComboBox | undefined = kind !== "combo" ? undefined : new ComboBox(`choices-${name}`, format(this.strings.choicesOf, name), {
            began: () => (this.typing = combo!.input),
            done: chosen => this.done(combo!.input, set, chosen),
        });
        const input = combo?.input ?? el("input", { type: "text", spellcheck: "false" });
        if (!combo) {
            input.addEventListener("change", () => set(input.value));
        }
        return {
            input,
            element: combo?.element ?? input,
            show: ({ choices, editor, value, display }) => {
                const text = display ?? value ?? "";
                setAttributes(input, { inputmode: editor === "number" ? "decimal" : undefined, placeholder: value === null ? this.strings.severalValues : undefined });
                input.readOnly = this.held;
                if (combo) {
                    combo.update(choices, value, text);
                } else if (input.value !== text) {
                    input.value = text;
                }
            },
        };
    }

    private describe(target: EventTarget | null): void {
        const row = (target as HTMLElement | null)?.closest<HTMLElement>(".property");
        if (row) {
            this.description.textContent = row.dataset.description ?? "";
        }
    }
}
