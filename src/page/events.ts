// The events of the selected control, or of the form: the handled ones are bold, and each row goes to its handler, which the platform writes when there is
// none. The rows are an ARIA grid: the arrow keys go from row to row, and the Tab key to the row's button.
import { type ControlId, type EventsResult, type FormEvent, type PageStrings, keyOf } from "../designer";
import { byName, el, format, setAttributes } from "./dom";
import { Kept, keep, say } from "./keep";
import { moveIn, typedIn } from "./listbox";

// letters typed one soon after another make one word.
const TypingPause = 700;

export class EventList {
    private readonly rows = el("div", { class: "rows", role: "grid" });
    private readonly note = el("p", { role: "status" });
    private readonly description = el("div", { class: "description", id: "event-description" });
    readonly element = el("section", { class: "events" }, this.note, this.rows, this.description);

    // the control whose events are shown, and nothing when several controls are selected.
    private control: ControlId | null | undefined = null;
    private events: readonly FormEvent[] = [];
    // the event whose row the Tab key stops on.
    private active: string | undefined;
    private typed = "";
    private typedAt = 0;
    private readonly kept = new Kept<HTMLElement>();

    constructor(private readonly strings: PageStrings, private readonly choose: (control: ControlId | null, event: string) => void) {
        this.rows.setAttribute("aria-label", strings.events);
        this.say(null);
        this.rows.addEventListener("focusin", event => this.activate(this.rowOf(event.target)));
        this.rows.addEventListener("keydown", event => this.key(event));
        this.rows.addEventListener("dblclick", event => {
            if (!this.isButton(event.target)) {
                this.take(this.rowOf(event.target));
            }
        });
        // the second click of a double-click on the button asks for nothing more.
        this.rows.addEventListener("click", event => {
            if (this.isButton(event.target) && event.detail < 2) {
                this.take(this.rowOf(event.target));
            }
        });
    }

    /** The control the events are to be of: what was shown of another goes. */
    of(control: ControlId | null | undefined): void {
        const same = this.control === control || (this.control !== undefined && control !== undefined && keyOf(this.control) === keyOf(control));
        this.control = control;
        if (!same) {
            this.events = [];
            this.active = undefined;
            this.draw();
            this.say(control === undefined ? this.strings.oneControl : null);
        }
    }

    show(control: ControlId | null, result: EventsResult): void {
        // an answer about a control that is no longer the selection comes before the one that is.
        if (this.control === undefined || keyOf(this.control) !== keyOf(control)) {
            return;
        }

        this.events = [...result.events].sort(byName);
        this.draw();
        this.say(result.problem);
    }

    private say(note: string | null): void {
        this.note.textContent = note ?? "";
        this.note.hidden = !note;
    }

    private draw(): void {
        // the focus stays on the event it is on, once a handler is written or the module changes.
        const focused = this.rows.contains(document.activeElement) ? document.activeElement : null;
        const onButton = this.isButton(focused);
        const { scrollTop } = this.rows;
        const take = this.kept.draw();
        keep(this.rows, this.events.map(event => {
            const row = take(`${event.name}\n${event.isDefault}`, () => this.row(event));
            this.mark(row, event);
            return row;
        }));
        this.rows.scrollTop = scrollTop;
        const row = this.all.find(row => row.dataset.name === this.active) ?? this.all.find((_, index) => this.events[index].isDefault) ?? this.all[0];
        this.activate(row);
        if (focused) {
            // what the user is on keeps the keyboard while its event is there.
            const next = this.rows.contains(focused) ? focused as HTMLElement : onButton ? row?.querySelector<HTMLElement>(".more") : row;
            if (next && document.activeElement !== next) {
                next.focus();
            }
        }
    }

    private row({ name, isDefault }: FormEvent): HTMLElement {
        const row = el("div", { class: "event", role: "row", "aria-describedby": "event-description" },
            el("span", { class: "name", role: "gridcell", title: name }, name, ...(isDefault ? [" ", el("span", { class: "mark" }, this.strings.defaultEvent)] : [])),
            el("span", { role: "gridcell" }, el("button", { type: "button", class: "more" }, "…")));
        row.dataset.name = name;
        return row;
    }

    // what a row says that a handler written, or gone, changes.
    private mark(row: HTMLElement, { name, isDefault, isHandled }: FormEvent): void {
        const { strings } = this;
        const label = format(isHandled ? strings.goToHandler : strings.writeHandler, name);
        const marks = [...(isDefault ? [strings.defaultSpoken] : []), ...(isHandled ? [strings.handled] : [])];
        row.setAttribute("aria-label", [name, ...marks].join(", "));
        setAttributes(row.querySelector(".more")!, { "aria-label": label, title: label });
        row.classList.toggle("handled", isHandled);
    }

    private get all(): HTMLElement[] {
        return [...this.rows.querySelectorAll<HTMLElement>(".event")];
    }

    private rowOf(target: EventTarget | null): HTMLElement | undefined {
        return (target as HTMLElement | null)?.closest<HTMLElement>(".event") ?? undefined;
    }

    private isButton(target: EventTarget | null): boolean {
        return !!(target as HTMLElement | null)?.closest(".more");
    }

    private activate(row: HTMLElement | undefined): void {
        this.active = row?.dataset.name ?? this.active;
        for (const other of this.all) {
            other.tabIndex = other.querySelector<HTMLElement>(".more")!.tabIndex = other === row ? 0 : -1;
        }
        say(this.description, this.events.find(({ name }) => name === row?.dataset.name)?.description ?? "");
    }

    private take(row: HTMLElement | undefined): void {
        if (row && this.control !== undefined) {
            this.choose(this.control, row.dataset.name!);
        }
    }

    private key(event: KeyboardEvent): void {
        if (event.ctrlKey || event.altKey || event.metaKey) {
            return;
        }

        const { key } = event;
        const rows = this.all;
        const at = rows.indexOf(this.rowOf(event.target)!);
        const to = moveIn(key, at, rows.length);
        if (to !== undefined) {
            rows[to].focus();
        } else if (this.isButton(event.target)) {
            // Enter and the space bar press the button by themselves.
            return;
        } else if (key === "Enter") {
            this.take(rows[at]);
        } else if (key.length === 1 && key !== " ") {
            this.typed = event.timeStamp - this.typedAt > TypingPause ? key : this.typed + key;
            this.typedAt = event.timeStamp;
            rows[typedIn(this.events.map(({ name }) => name), at, this.typed)].focus();
        } else {
            return;
        }
        event.preventDefault();
    }
}
