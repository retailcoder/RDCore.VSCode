// The list of the selection's properties, by category, with the description of the one that has the focus.
import { type ControlId, type FormProperty, type PageStrings, keyOf } from "../designer";
import { el, format } from "./dom";

export class PropertyList {
    private readonly title = el("h2");
    private readonly rows = el("div", { class: "rows" });
    private readonly description = el("div", { class: "description", id: "property-description" });
    readonly element = el("section", { class: "properties" }, this.title, this.rows, this.description);

    constructor(private readonly strings: PageStrings) {
        this.rows.addEventListener("focusin", event => this.describe(event.target));
        this.rows.addEventListener("click", event => this.describe(event.target));
    }

    show(controls: readonly ControlId[], properties: readonly FormProperty[]): void {
        const only = controls.length === 1 ? keyOf(controls[0]) : undefined;
        this.title.textContent = controls.length === 0 ? this.strings.form : only ?? format(this.strings.severalControls, controls.length);

        const categories = Map.groupBy(properties, property => property.category);
        const focused = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".property")?.dataset.name;
        const { scrollTop } = this.rows;
        this.rows.replaceChildren(...[...categories].map(([category, ones]) =>
            el("dl", { "aria-label": category }, el("div", { class: "category" }, category), ...ones.map(property => this.row(property)))));
        this.rows.scrollTop = scrollTop;
        const again = focused === undefined ? undefined : [...this.rows.querySelectorAll<HTMLElement>(".property")].find(row => row.dataset.name === focused);
        this.description.textContent = again?.dataset.description ?? "";
        again?.focus();
    }

    private row(property: FormProperty): HTMLElement {
        const value = el("dd", {}, property.value ?? el("em", {}, this.strings.severalValues));
        const row = el("div", { class: "property", tabindex: 0, "aria-describedby": "property-description" }, el("dt", {}, property.name), value);
        row.classList.toggle("changed", !property.isDefault);
        row.dataset.name = property.name;
        row.dataset.description = property.description;
        return row;
    }

    private describe(target: EventTarget | null): void {
        const row = (target as HTMLElement | null)?.closest<HTMLElement>(".property");
        if (row) {
            this.description.textContent = row.dataset.description ?? "";
        }
    }
}
