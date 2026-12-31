// The list of the selection's properties, by category or by name, with the description of the one that has the focus. On a platform that edits, each value has
// its editor; what the value may be is the platform's to say.
import { type ControlId, type FormFont, type FormProperty, type PageStrings, type PropertiesResult, NameProperty, keyOf } from "../designer";
import { ComboBox } from "./comboBox";
import { byName, el, format, setAttributes } from "./dom";
import type { Folds } from "./folds";
import { askFont } from "./fontDialog";
import { picker, swatch } from "./swatch";

type SetProperty = (controls: readonly ControlId[], property: string, value: string | null, font?: FormFont) => void;
type Rename = (control: ControlId | null, newName: string) => void;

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

    constructor(private readonly strings: PageStrings, private readonly set: SetProperty, private readonly rename: Rename, private readonly folds: Folds) {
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
        return row.querySelector<HTMLElement>("input[type=\"text\"], select, button.more") ?? row;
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

        const focused = this.rows.contains(document.activeElement) ? this.nameAt(document.activeElement) : undefined;
        const focusedGroup = this.rows.contains(document.activeElement) && document.activeElement!.matches(".fold")
            ? document.activeElement!.closest<HTMLElement>("[data-fold]")?.dataset.fold : undefined;
        const { scrollTop } = this.rows;
        const old = this.rows.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement ? document.activeElement : undefined;
        const onSwatch = old?.type === "color";
        // the categories are in the platform's order; the order of the names is the editor's.
        this.rows.replaceChildren(...(this.byCategory
            ? [...Map.groupBy(properties, property => property.category)].map(([category, ones]) =>
                this.folds.group("properties", category, ones.map(property => this.row(controls, property))))
            : [...properties].sort(byName).map(property => this.row(controls, property))));
        if (problem) {
            this.rows.prepend(el("p", { role: "status" }, problem));
        }
        this.rows.scrollTop = scrollTop;
        const again = focused === undefined ? undefined : this.rowOf(focused);
        this.description.textContent = again?.dataset.description ?? "";
        const field = again && ((onSwatch && again.querySelector<HTMLElement>("input[type=\"color\"]")) || this.fieldOf(again));
        field?.focus();
        if (focusedGroup !== undefined) {
            [...this.rows.querySelectorAll<HTMLElement>("[data-fold]")].find(group => group.dataset.fold === focusedGroup)?.querySelector<HTMLElement>(".fold")?.focus();
        }
        if (field instanceof HTMLInputElement && field.type === "text") {
            // where the user is in the same text stays, so that what they type next goes where they put it.
            if (old && old.value === field.value) {
                field.setSelectionRange(old.selectionStart, old.selectionEnd);
            } else {
                field.select();
            }
        }
    }

    private row(controls: readonly ControlId[], property: FormProperty): HTMLElement {
        const renames = this.canCode && controls.length <= 1 && property.name === NameProperty;
        // a font is changed by its dialog, on a platform that edits one.
        const isFont = property.editor === "font";
        const canSet = renames || (this.canEdit && !property.isReadOnly && property.editor !== "none" && (!isFont || this.canCode));
        const row = el("div", { class: "property" }, el("span", { class: "name", title: property.name }, property.name));
        row.classList.toggle("changed", !property.isDefault);
        row.dataset.name = property.name;
        row.dataset.description = property.description;
        const color = property.editor === "color" ? property.value : null;
        if (!canSet) {
            if (color !== null) {
                row.append(swatch(color, format(this.strings.colorOf, color)));
            }
            row.append(el("span", { class: "value", title: property.display ?? property.value ?? undefined }, property.display ?? property.value ?? el("em", {}, this.strings.severalValues)));
            row.tabIndex = 0;
            row.setAttribute("aria-describedby", "property-description");
            return row;
        }

        if (isFont) {
            const shown = property.display ?? property.value;
            const label = format(this.strings.changeFont, property.name);
            const more = el("button", { type: "button", class: "more", "aria-label": label, "aria-describedby": "property-description", title: label }, "…");
            more.addEventListener("click", async () => {
                const font = await askFont(this.strings, property.name, property.font ?? null);
                if (font) {
                    this.set(controls, property.name, null, font);
                }
            });
            row.append(el("span", { class: "value", title: shown ?? undefined }, shown ?? el("em", {}, this.strings.severalValues)), more);
            this.addReset(row, controls, property);
            return row;
        }

        const set = (value: string): void => {
            if (!renames) {
                this.set(controls, property.name, value);
            } else {
                this.rename(controls[0] ?? null, value);
            }
        };
        if (color !== null) {
            const square = picker(color, format(this.strings.pickColor, property.name, color), () => (this.typing = square), chosen => this.done(square, set, chosen));
            square.disabled = this.held;
            square.setAttribute("aria-describedby", "property-description");
            row.append(square);
        }
        const field = this.field(property, set);
        const input = field instanceof ComboBox ? field.input : field;
        input.setAttribute("aria-label", property.name);
        input.setAttribute("aria-describedby", "property-description");
        row.append(field instanceof ComboBox ? field.element : field);
        if (!renames) {
            this.addReset(row, controls, property);
        }
        return row;
    }

    private addReset(row: HTMLElement, controls: readonly ControlId[], property: FormProperty): void {
        if (!property.isDefault) {
            const label = format(this.strings.reset, property.name);
            const reset = el("button", { type: "button", class: "reset", "aria-label": label, title: label }, "↺");
            reset.addEventListener("click", () => this.set(controls, property.name, null));
            row.append(reset);
        }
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

    private field(property: FormProperty, set: (value: string) => void): HTMLInputElement | HTMLSelectElement | ComboBox {
        const { choices, editor, value } = property;
        if ((editor === "choice" || editor === "yesNo") && choices.length > 0) {
            const select = el("select", {}, ...choices.map(choice => new Option(choice.label, choice.value)));
            // a value the platform doesn't list, as one written by hand, shows as it is, and several values as none.
            if (value !== null && !choices.some(choice => choice.value === value)) {
                select.prepend(new Option(value, value));
            }
            if (value === null) {
                select.selectedIndex = -1;
            } else {
                select.value = value;
            }
            select.addEventListener("change", () => set(select.value));
            return select;
        }

        const text = property.display ?? value ?? "";
        const combo = choices.length === 0 ? undefined : new ComboBox(choices, value, text, `choices-${property.name}`, format(this.strings.choicesOf, property.name), {
            began: () => (this.typing = combo!.input),
            done: chosen => this.done(combo!.input, set, chosen),
        });
        const input = combo?.input ?? el("input", { type: "text", spellcheck: "false" });
        setAttributes(input, { inputmode: editor === "number" ? "decimal" : undefined, placeholder: value === null ? this.strings.severalValues : undefined });
        input.readOnly = this.held;
        if (combo) {
            return combo;
        }
        input.value = text;
        input.addEventListener("change", () => set(input.value));
        return input;
    }

    private describe(target: EventTarget | null): void {
        const row = (target as HTMLElement | null)?.closest<HTMLElement>(".property");
        if (row) {
            this.description.textContent = row.dataset.description ?? "";
        }
    }
}
