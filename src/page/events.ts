// The list of the events of the selected control, over the form: a list that shows the handled ones in bold, which a native select can't. It follows the
// ARIA "select-only combobox": the focus stays on the field, and the option the keys are on is its active descendant.
import { type ControlId, type EventsResult, type FormEvent, type PageStrings, keyOf, renamedId } from "../designer";
import { el, setAttributes } from "./dom";
import { moveIn, typedIn } from "./listbox";

// letters typed one soon after another make one word.
const TypingPause = 700;

export class EventList {
    private readonly label = el("label", { id: "event-label" });
    private readonly field = el("div", {
        class: "combo", role: "combobox", tabindex: 0, "aria-labelledby": "event-label", "aria-controls": "event-options", "aria-expanded": "false", "aria-haspopup": "listbox",
    });
    private readonly options = el("ul", { id: "event-options", role: "listbox", "aria-labelledby": "event-label" });
    private readonly detail = el("div", { class: "detail", id: "event-detail" });
    private readonly popup = el("div", { class: "popup" }, this.options, this.detail);
    readonly element = el("div", { class: "field events" }, this.label, el("div", { class: "picker" }, this.field, this.popup));

    // the control whose events are shown, and nothing when several controls are selected.
    private control: ControlId | null | undefined = null;
    private result: EventsResult | undefined;
    private active = 0;
    private typed = "";
    private typedAt = 0;

    constructor(private readonly strings: PageStrings, private readonly choose: (control: ControlId | null, event: string) => void) {
        this.label.textContent = strings.event;
        this.field.textContent = strings.chooseEvent;
        this.field.setAttribute("aria-describedby", "event-detail");
        this.popup.hidden = true;
        this.element.hidden = true;
        this.field.addEventListener("click", () => (this.popup.hidden ? this.open() : this.close()));
        this.field.addEventListener("keydown", event => this.key(event));
        this.field.addEventListener("blur", () => this.close());
        // a press on the list leaves the focus on the field.
        this.popup.addEventListener("pointerdown", event => event.preventDefault());
        this.options.addEventListener("click", event => this.take(this.indexOf(event.target)));
        this.options.addEventListener("pointermove", event => this.move(this.indexOf(event.target)));
    }

    enable(shown: boolean): void {
        this.element.hidden = !shown;
        this.close();
    }

    /** The control the events are to be of: what was shown of another goes. */
    of(control: ControlId | null | undefined): void {
        const same = this.control === control || (this.control !== undefined && control !== undefined && keyOf(this.control) === keyOf(control));
        this.control = control;
        if (!same) {
            this.result = undefined;
            this.close();
        }
        setAttributes(this.field, { "aria-disabled": control === undefined ? "true" : undefined });
    }

    /** The control whose events are shown has a new name; they are still its own. */
    renamed(from: ControlId, to: ControlId): void {
        if (this.control) {
            this.control = renamedId(this.control, from, to);
        }
    }

    show(control: ControlId | null, result: EventsResult): void {
        // an answer about a control that is no longer the selection comes before the one that is.
        if (this.control === undefined || keyOf(this.control) !== keyOf(control)) {
            return;
        }

        const on = this.events[this.active]?.name;
        this.result = result;
        this.active = Math.max(0, this.events.findIndex(event => event.name === on));
        if (!this.popup.hidden) {
            this.draw();
        }
    }

    private get events(): readonly FormEvent[] {
        return this.result?.events ?? [];
    }

    private open(): void {
        if (this.control === undefined || !this.result) {
            return;
        }

        this.active = Math.max(0, this.events.findIndex(event => event.isDefault));
        this.popup.hidden = false;
        this.field.setAttribute("aria-expanded", "true");
        this.draw();
    }

    private close(): void {
        this.popup.hidden = true;
        this.field.setAttribute("aria-expanded", "false");
        this.field.removeAttribute("aria-activedescendant");
    }

    private draw(): void {
        const problem = this.result?.problem;
        this.options.replaceChildren(...this.events.map((event, index) => {
            const option = el("li", { role: "option", id: `event-${index}`, title: event.description }, el("span", { class: "name" }, event.name));
            option.classList.toggle("handled", event.isHandled);
            if (event.isDefault) {
                option.append(" ", el("span", { class: "mark" }, this.strings.defaultEvent));
            }
            if (event.isHandled) {
                option.append(el("span", { class: "spoken" }, `, ${this.strings.handled}`));
            }
            return option;
        }));
        if (problem) {
            this.options.prepend(el("li", { role: "option", "aria-disabled": "true" }, problem));
        }
        this.move(this.active);
    }

    private indexOf(target: EventTarget | null): number {
        const id = (target as HTMLElement | null)?.closest<HTMLElement>("li[id]")?.id;
        return id ? Number(id.slice("event-".length)) : -1;
    }

    private move(index: number): void {
        const event = this.events[index];
        if (!event) {
            return;
        }

        this.active = index;
        for (const option of this.options.querySelectorAll<HTMLElement>("li[id]")) {
            const active = option.id === `event-${index}`;
            option.setAttribute("aria-selected", String(active));
            option.classList.toggle("active", active);
            if (active) {
                option.scrollIntoView({ block: "nearest" });
            }
        }
        this.field.setAttribute("aria-activedescendant", `event-${index}`);
        this.detail.textContent = event.description;
    }

    private take(index: number): void {
        const event = this.events[index];
        if (event && this.control !== undefined) {
            this.close();
            this.choose(this.control, event.name);
        }
    }

    private key(event: KeyboardEvent): void {
        if (event.ctrlKey || event.metaKey) {
            return;
        }

        const { key } = event;
        if (this.popup.hidden) {
            if (key === "Enter" || key === " " || key === "ArrowDown" || key === "ArrowUp") {
                event.preventDefault();
                this.open();
            }
            return;
        }

        const to = moveIn(key, this.active, this.events.length);
        if (to !== undefined) {
            this.move(to);
        } else if (key === "Enter" || key === " ") {
            this.take(this.active);
        } else if (key === "Escape") {
            this.close();
        } else if (key.length === 1) {
            this.typed = event.timeStamp - this.typedAt > TypingPause ? key : this.typed + key;
            this.typedAt = event.timeStamp;
            this.move(typedIn(this.events.map(({ name }) => name), this.active, this.typed));
        } else {
            // Tab leaves the list as it goes.
            return;
        }
        event.preventDefault();
        event.stopPropagation();
    }
}
