// A text field with a list of values to choose from, which takes any other text as well. Unlike the browser's own (datalist), the list opened over a field that
// has a value has them all: only what the user types filters it.
import type { PropertyChoice } from "../designer";
import { el, setAttributes } from "./dom";
import { moveIn } from "./listbox";

export interface ComboBoxEvents {
    /** The user opened the list or typed: the field stays as it is until `done`. */
    began(): void;
    /** The user is done: with a value to set, or with nothing changed. */
    done(value?: string): void;
}

export class ComboBox {
    readonly input: HTMLInputElement;
    readonly element: HTMLElement;
    private readonly list: HTMLElement;
    // the choices listed: all of them, or those that have what was typed.
    private listed: readonly PropertyChoice[] = [];
    private active = -1;
    private isOpen = false;
    private isTyped = false;

    private choices: readonly PropertyChoice[] = [];
    // nothing when the controls differ; `text` is what the field shows of it.
    private value: string | null = null;
    private text = "";

    constructor(id: string, showLabel: string, private readonly events: ComboBoxEvents) {
        this.list = el("ul", { class: "choices", id, role: "listbox", "aria-label": showLabel });
        this.list.hidden = true;
        this.input = el("input", { type: "text", spellcheck: "false", autocomplete: "off", role: "combobox", "aria-autocomplete": "list", "aria-expanded": "false", "aria-controls": id });
        const arrow = el("button", { type: "button", class: "arrow", tabindex: -1, "aria-label": showLabel, title: showLabel }, "▾");
        this.element = el("div", { class: "combo" }, this.input, arrow, this.list);

        this.input.addEventListener("click", () => this.open());
        this.input.addEventListener("input", () => this.filter());
        this.input.addEventListener("keydown", event => this.onKey(event));
        this.input.addEventListener("blur", () => this.leave());
        // the field says itself what is set, and when.
        this.input.addEventListener("change", event => event.stopPropagation());
        // the keyboard stays in the field while the mouse is on the arrow or in the list.
        for (const part of [arrow, this.list]) {
            part.addEventListener("mousedown", event => event.preventDefault());
        }
        arrow.addEventListener("click", () => {
            this.input.focus();
            if (this.isOpen) {
                this.close();
            } else {
                this.open();
            }
        });
        this.list.addEventListener("click", event => {
            const option = (event.target as HTMLElement).closest<HTMLElement>("[role=\"option\"]");
            if (option) {
                this.take(this.listed[Number(option.dataset.index)].value);
            }
        });
    }

    /** Shows a value and its choices, as the platform has them now: not while the user's list is open, or what they typed isn't sent. */
    update(choices: readonly PropertyChoice[], value: string | null, text: string): void {
        this.choices = choices;
        this.value = value;
        this.text = text;
        if (this.input.value !== text) {
            this.input.value = text;
        }
    }

    private open(): void {
        if (!this.isOpen && !this.input.readOnly) {
            this.show(this.choices, this.choices.findIndex(choice => choice.value === (this.isTyped ? this.input.value : this.value)));
            // what is typed next takes the place of the value, so that it alone filters.
            this.input.select();
        }
    }

    private filter(): void {
        this.isTyped = true;
        const typed = this.input.value.trim().toLowerCase();
        const labels = this.choices.map(choice => choice.label.toLowerCase());
        const matches = this.choices.filter((_, index) => labels[index].includes(typed));
        if (typed === "" || matches.length === 0) {
            this.show(this.choices, -1);
        } else {
            const best = this.exact(typed) ?? this.choices.find((_, index) => labels[index].startsWith(typed));
            this.show(matches, best ? matches.indexOf(best) : 0);
        }
    }

    private exact(text: string): PropertyChoice | undefined {
        return this.choices.find(choice => choice.label.toLowerCase() === text.trim().toLowerCase());
    }

    private show(choices: readonly PropertyChoice[], active: number): void {
        this.listed = choices;
        this.list.replaceChildren(...choices.map((choice, index) => el("li", { role: "option", id: `${this.list.id}-${index}`, "data-index": index }, choice.label)));
        this.isOpen = true;
        this.list.hidden = false;
        this.input.setAttribute("aria-expanded", "true");
        this.activate(active);
        this.events.began();
    }

    private activate(index: number): void {
        this.active = index;
        [...this.list.children].forEach((option, at) => option.setAttribute("aria-selected", String(at === index)));
        const option = this.list.children[index];
        setAttributes(this.input, { "aria-activedescendant": option?.id });
        option?.scrollIntoView({ block: "nearest" });
    }

    private onKey(event: KeyboardEvent): void {
        if (event.isComposing || this.input.readOnly) {
            return;
        }

        const { key } = event;
        if (key === "ArrowDown" || key === "ArrowUp" || key === "PageDown" || key === "PageUp") {
            event.preventDefault();
            if (this.isOpen) {
                this.activate(moveIn(key, this.active, this.listed.length)!);
            } else if (key === "ArrowDown") {
                this.open();
            }
        } else if (key === "Enter" && (this.isOpen || this.isTyped)) {
            event.preventDefault();
            this.take(this.isOpen && this.active >= 0 ? this.listed[this.active].value : this.typedValue());
        } else if (key === "Escape" && (this.isOpen || this.isTyped)) {
            event.preventDefault();
            event.stopPropagation();
            this.input.value = this.text;
            this.isTyped = false;
            this.close();
        }
    }

    // a choice typed in full is the choice, whatever its case.
    private typedValue(): string {
        return this.exact(this.input.value)?.value ?? this.input.value;
    }

    private take(value: string): void {
        const isNew = value !== this.value && value !== this.text;
        this.isTyped = false;
        this.hide();
        if (isNew) {
            this.input.value = this.value = this.text = value;
            this.events.done(value);
        } else {
            this.input.value = this.text;
            this.events.done();
        }
    }

    private leave(): void {
        if (this.isTyped && document.activeElement !== this.input) {
            this.take(this.typedValue());
        } else if (this.isOpen) {
            // or the window lost the keyboard, not the field: what is typed in it stays.
            this.close();
        }
    }

    private close(): void {
        this.hide();
        if (!this.isTyped) {
            this.events.done();
        }
    }

    private hide(): void {
        this.isOpen = false;
        this.list.hidden = true;
        setAttributes(this.input, { "aria-expanded": "false", "aria-activedescendant": undefined });
    }
}
