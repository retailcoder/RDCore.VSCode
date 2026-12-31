// Small helpers of the page. Text from a form is only ever written as text (textContent, value, an attribute), never as HTML.

export type Attributes = Record<string, string | number | boolean | undefined>;

/** A new element, with its attributes and its content; true writes an empty attribute, and false or undefined none. */
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Attributes = {}, ...content: (Node | string)[]): HTMLElementTagNameMap[K] {
    const element = document.createElement(tag);
    setAttributes(element, attributes);
    element.append(...content);
    return element;
}

export function setAttributes(element: Element, attributes: Attributes): void {
    for (const [name, value] of Object.entries(attributes)) {
        if (value === undefined || value === false) {
            element.removeAttribute(name);
        } else {
            element.setAttribute(name, value === true ? "" : String(value));
        }
    }
}

export function format(text: string, ...values: (string | number)[]): string {
    return text.replace(/\{(\d)\}/g, (_, index) => String(values[Number(index)]));
}

const Svg = "http://www.w3.org/2000/svg";

/** An icon of one path in a 16 by 16 box, in the colour of the text, that a screen reader doesn't see; with no path it takes its place all the same. */
export function icon(data: string | undefined): SVGSVGElement {
    const svg = document.createElementNS(Svg, "svg");
    setAttributes(svg, { class: "icon", viewBox: "0 0 16 16", "aria-hidden": "true", focusable: "false" });
    if (data) {
        const path = document.createElementNS(Svg, "path");
        path.setAttribute("d", data);
        svg.append(path);
    }
    return svg;
}

/** The order of names in an alphabetical list, whatever their case. */
export function byName(a: { readonly name: string }, b: { readonly name: string }): number {
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}
