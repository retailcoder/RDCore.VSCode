// The small square of a colour beside its value, and the browser's colour picker, which opens from it.
import { el, setAttributes } from "./dom";

/** The colour a value is, as the browser's picker writes it, or nothing for one the platform names, such as a system colour: the editor doesn't guess it. */
export function colorOf(value: string): string | undefined {
    return /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : undefined;
}

/** The colour of a value that can't be changed. */
export function swatch(value: string, name: string): HTMLElement {
    const color = colorOf(value);
    const square = el("span", { class: color ? "swatch" : "swatch unknown", role: "img", "aria-label": name, title: name });
    if (color) {
        square.style.backgroundColor = color;
    }
    return square;
}

// how each picker is told another value.
const pickers = new WeakMap<HTMLInputElement, (value: string, name: string) => void>();

/** Shows another value in a picker, as the platform has it now: not while the picker is open. */
export function showColor(input: HTMLInputElement, value: string, name: string): void {
    pickers.get(input)!(value, name);
}

/** The colour of a value, which opens the picker; for a colour the editor doesn't know, from just off white:
 * the browser says nothing when the colour picked is the one it has, and white is picked from there too. `done` has the colour chosen, once, or nothing. */
export function picker(value: string, name: string, began: () => void, done: (color?: string) => void): HTMLInputElement {
    const input = el("input", { type: "color" });
    let from = "";
    const show = (value: string, name: string): void => {
        const color = colorOf(value);
        from = color ?? "#fffffe";
        input.value = from;
        setAttributes(input, { class: color ? "swatch" : "swatch unknown", "aria-label": name, title: name });
    };
    show(value, name);
    pickers.set(input, show);
    input.addEventListener("click", began);
    const finish = (): void => {
        const chosen = input.value;
        const isNew = chosen !== from;
        from = chosen;
        done(isNew ? chosen.toUpperCase() : undefined);
    };
    // the browser says "input" at each move in the picker, and "change" once, when it closes; a click elsewhere on the page takes the keyboard first.
    input.addEventListener("change", event => {
        event.stopPropagation();
        finish();
    });
    input.addEventListener("blur", () => {
        if (document.activeElement !== input) {
            finish();
        }
    });
    return input;
}
