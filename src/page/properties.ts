// The list of the selection's properties, by category, with the description of the one that has the focus. On a platform that edits, each value has
// its editor; what the value may be is the platform's to say.
import { type ControlId, type FormFont, type FormProperty, type PageStrings, type PropertiesResult, keyOf, renamedId } from "../designer";
import { el, format } from "./dom";
import type { Folds } from "./folds";
import { askFont } from "./fontDialog";

type SetProperty = (controls: readonly ControlId[], property: string, value: string | null, font?: FormFont) => void;
type Rename = (control: ControlId | null, newName: string) => void;

// the property that names a control: it is changed by the rename, so that the code follows.
const NameProperty = "Name";

export class PropertyList {
    private readonly title = el("h2");
    private readonly rows = el("div", { class: "rows" });
    private readonly description = el("div", { class: "description", id: "property-description" });
    readonly element = el("section", { class: "properties" }, this.title, this.rows, this.description);
    private canEdit = false;
    private canCode = false;
    // the rows' editors are of these very controls, which a rename changes in place.
    private last: { controls: ControlId[]; result: PropertiesResult } | undefined;
    // the field whose text the user is changing: the list is not made again under it.
    private typing: HTMLElement | undefined;

    constructor(private readonly strings: PageStrings, private readonly set: SetProperty, private readonly rename: Rename, private readonly folds: Folds) {
        this.rows.addEventListener("focusin", event => this.describe(event.target));
        this.rows.addEventListener("click", event => this.describe(event.target));
        this.rows.addEventListener("input", event => (this.typing = event.target as HTMLElement));
        this.rows.addEventListener("change", () => (this.typing = undefined));
        this.rows.addEventListener("focusout", () => {
            if (this.typing) {
                this.typing = undefined;
                // the focus is where it goes by then.
                setTimeout(() => this.draw());
            }
        });
    }

    enable(canEdit: boolean, canCode: boolean): void {
        this.canEdit = canEdit;
        this.canCode = canCode;
        this.draw();
    }

    /** The name the list shows for these controls, or nothing when it is of others or has none. */
    nameOf(controls: readonly ControlId[]): string | null {
        return this.last && this.isOf(controls) ? (this.last.result.properties.find(property => property.name === NameProperty)?.value ?? null) : null;
    }

    /** Whether the user is in the list: no answer of the platform's takes the focus from it. */
    get hasFocus(): boolean {
        return this.element.contains(document.activeElement);
    }

    /** Whether the user has typed in a field what isn't sent yet. */
    get isTyping(): boolean {
        return this.typing !== undefined;
    }

    /** A control has a new name: the list is still of it, and what is typed in it goes on. */
    renamed(from: ControlId, to: ControlId): void {
        if (this.last) {
            const { controls } = this.last;
            controls.forEach((control, index) => (controls[index] = renamedId(control, from, to)));
            this.drawTitle(controls);
        }
    }

    show(controls: readonly ControlId[], result: PropertiesResult): void {
        const same = this.isOf(controls);
        this.last = { controls: same ? this.last!.controls : [...controls], result };
        if (!same) {
            this.typing = undefined;
        }
        this.draw();
    }

    private isOf(controls: readonly ControlId[]): boolean {
        return this.last?.controls.map(keyOf).join("\n") === controls.map(keyOf).join("\n");
    }

    private drawTitle(controls: readonly ControlId[]): void {
        const only = controls.length === 1 ? keyOf(controls[0]) : undefined;
        this.title.textContent = controls.length === 0 ? this.strings.form : only ?? format(this.strings.severalControls, controls.length);
    }

    private draw(): void {
        if (!this.last || this.typing) {
            return;
        }

        const { controls, result: { properties, problem } } = this.last;
        this.drawTitle(controls);

        const categories = Map.groupBy(properties, property => property.category);
        const focused = this.rows.contains(document.activeElement) ? document.activeElement!.closest<HTMLElement>(".property")?.dataset.name : undefined;
        const focusedGroup = this.rows.contains(document.activeElement) && document.activeElement!.matches(".fold")
            ? document.activeElement!.closest<HTMLElement>("[data-fold]")?.dataset.fold : undefined;
        const { scrollTop } = this.rows;
        const old = this.rows.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement ? document.activeElement : undefined;
        this.rows.replaceChildren(...[...categories].map(([category, ones]) =>
            this.folds.group("properties", category, ones.map(property => this.row(controls, property)))));
        if (problem) {
            this.rows.prepend(el("p", { role: "status" }, problem));
        }
        this.rows.scrollTop = scrollTop;
        const again = focused === undefined ? undefined : [...this.rows.querySelectorAll<HTMLElement>(".property")].find(row => row.dataset.name === focused);
        this.description.textContent = again?.dataset.description ?? "";
        const field = again?.querySelector<HTMLElement>("input, select, button.more") ?? again;
        field?.focus();
        if (focusedGroup !== undefined) {
            [...this.rows.querySelectorAll<HTMLElement>("[data-fold]")].find(group => group.dataset.fold === focusedGroup)?.querySelector<HTMLElement>(".fold")?.focus();
        }
        if (field instanceof HTMLInputElement) {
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
        if (!canSet) {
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

        const field = this.field(property);
        field.setAttribute("aria-label", property.name);
        field.setAttribute("aria-describedby", "property-description");
        field.addEventListener("change", () => {
            if (!renames) {
                this.set(controls, property.name, field.value);
            } else if (field.value !== property.value) {
                this.rename(controls[0] ?? null, field.value);
            }
        });
        row.append(field, ...field.querySelectorAll("datalist"));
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

    private field(property: FormProperty): HTMLInputElement | HTMLSelectElement {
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
            return select;
        }

        const list = `choices-${property.name}`;
        const input = el("input", {
            type: "text", spellcheck: "false", inputmode: editor === "number" ? "decimal" : undefined, list: choices.length > 0 ? list : undefined,
            placeholder: value === null ? this.strings.severalValues : undefined,
        });
        input.value = property.display ?? value ?? "";
        if (choices.length > 0) {
            const options = el("datalist", { id: list }, ...choices.map(choice => new Option(choice.label, choice.value)));
            input.append(options);
        }
        return input;
    }

    private describe(target: EventTarget | null): void {
        const row = (target as HTMLElement | null)?.closest<HTMLElement>(".property");
        if (row) {
            this.description.textContent = row.dataset.description ?? "";
        }
    }
}
