// The sides a control holds on to, as its Anchor has them: a switch for each side the platform names.
import { type FormProperty } from "../designer";
import { el, setAttributes } from "./dom";

// what the platform calls no side.
const None = "None";

/** The switches of a property; `set` has the whole value once the user changes one. */
export function sides(name: string, set: (value: string) => void): { readonly element: HTMLElement; show(property: FormProperty): void } {
    const element = el("div", { class: "sides", role: "group", "aria-label": name, "aria-describedby": "property-description" });
    let switches: { readonly side: string; readonly button: HTMLButtonElement }[] = [];
    const isOn = (button: HTMLButtonElement): boolean => button.getAttribute("aria-pressed") === "true";

    const made = (side: string): { readonly side: string; readonly button: HTMLButtonElement } => {
        const button = el("button", { type: "button", class: `side-switch ${side.toLowerCase()}` });
        button.addEventListener("click", () => {
            // it shows at once, so that another click before the platform's answer goes on from there.
            const on = !isOn(button);
            for (const other of switches) {
                setAttributes(other.button, { "aria-pressed": String(other.button === button ? on : isOn(other.button)) });
            }
            set(switches.filter(other => isOn(other.button)).map(other => other.side).join(", ") || None);
        });
        return { side, button };
    };

    return {
        element,
        show: ({ choices, value }) => {
            if (switches.map(({ side }) => side).join() !== choices.map(choice => choice.value).join()) {
                switches = choices.map(choice => made(choice.value));
                element.replaceChildren(...switches.map(({ button }) => button));
            }
            const on = value?.split(",").map(side => side.trim());
            for (const [index, { side, button }] of switches.entries()) {
                // the controls selected differ: neither on nor off, and the first one turned on is the only one.
                setAttributes(button, { "aria-pressed": on ? String(on.includes(side)) : "mixed", "aria-label": choices[index].label, title: choices[index].label });
            }
        },
    };
}
