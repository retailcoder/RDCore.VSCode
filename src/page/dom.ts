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

/** The order of names in an alphabetical list, whatever their case. */
export function byName(a: { readonly name: string }, b: { readonly name: string }): number {
    return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
}
