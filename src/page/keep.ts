// What a redraw leaves on the page. An element that is taken out, even to be put back at once, loses what the user is doing on it: the click of a press
// that began there, its focus, its open list, the place in its text.

/** Makes a parent's children these, in this order: a child that stays where it is isn't touched. */
export function keep(parent: Element, children: readonly Element[]): void {
    for (const child of [...parent.children]) {
        if (!children.includes(child)) {
            child.remove();
        }
    }
    children.forEach((child, at) => {
        if (parent.children[at] !== child) {
            parent.insertBefore(child, parent.children[at] ?? null);
        }
    });
}

/**
 * The elements made for a list's items, by key: an item that is there again keeps its own. `draw` begins a drawing and gives what takes an element for a key,
 * made by `make` when the last drawing had none; a key the drawing doesn't ask for is forgotten.
 */
export class Kept<T> {
    private last = new Map<string, T>();

    draw(): (key: string, make: () => T) => T {
        const before = this.last;
        const now = this.last = new Map<string, T>();
        return (key, make) => {
            // two items of one key have an element each.
            let own = key;
            for (let at = 1; now.has(own); at++) {
                own = `${key}\u0000${at}`;
            }
            const made = before.get(own) ?? make();
            now.set(own, made);
            return made;
        };
    }
}

/** Sets an element's text when it is another. */
export function say(element: Element, text: string): void {
    if (element.textContent !== text) {
        element.textContent = text;
    }
}
