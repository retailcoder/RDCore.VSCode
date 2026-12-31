// A border between a panel and the drawing, which the mouse and the arrow keys move: the ARIA "window splitter".
import { el, setAttributes } from "./dom";
import { type Limits, within } from "./panels";

// how far an arrow key moves a border.
const Step = 8;

export class Border {
    readonly element: HTMLElement;
    private width = 0;
    // the mouse and the panel's width when the button went down.
    private from: { readonly x: number; readonly width: number } | undefined;

    /** `grows` is the way the border goes when its panel gets wider: 1 for right, -1 for left. `move` hears each width, and `done` the end of a move. */
    constructor(label: string, panel: string, private readonly limits: Limits, private readonly grows: 1 | -1,
        private readonly move: (width: number) => void, private readonly done: () => void) {
        this.element = el("div", {
            class: "border", role: "separator", tabindex: 0, "aria-orientation": "vertical", "aria-label": label, "aria-controls": panel,
            "aria-valuemin": limits.least, "aria-valuemax": limits.most,
        });
        this.element.addEventListener("pointerdown", event => {
            if (event.button === 0) {
                this.from = { x: event.clientX, width: this.width };
                this.element.setPointerCapture(event.pointerId);
            }
        });
        this.element.addEventListener("pointermove", event => {
            if (this.from) {
                this.to(this.from.width + (event.clientX - this.from.x) * grows);
            }
        });
        for (const end of ["pointerup", "pointercancel"] as const) {
            this.element.addEventListener(end, () => {
                const moved = this.from && this.from.width !== this.width;
                this.from = undefined;
                if (moved) {
                    this.done();
                }
            });
        }
        this.element.addEventListener("keydown", event => this.key(event));
    }

    /** The width its panel has. */
    show(width: number): void {
        this.width = width;
        setAttributes(this.element, { "aria-valuenow": width, "aria-valuetext": `${width} px` });
    }

    private to(width: number): void {
        const next = within(this.limits, width);
        if (next !== this.width) {
            this.move(next);
        }
    }

    private key(event: KeyboardEvent): void {
        if (event.ctrlKey || event.altKey || event.metaKey) {
            return;
        }
        const { least, most } = this.limits;
        const width = event.key === "ArrowRight" ? this.width + Step * this.grows : event.key === "ArrowLeft" ? this.width - Step * this.grows
            : event.key === "Home" ? least : event.key === "End" ? most : undefined;
        if (width !== undefined) {
            event.preventDefault();
            this.to(width);
            this.done();
        }
    }
}
