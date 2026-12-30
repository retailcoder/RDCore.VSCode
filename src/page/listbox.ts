// The keys of a list of options. No page API here, so the tests run it.

// the options a page key skips.
const Page = 10;

/** The option a key goes to, in a list of `count` options at option `at`; nothing for a key that doesn't move. */
export function moveIn(key: string, at: number, count: number): number | undefined {
    const to = key === "ArrowDown" ? at + 1 : key === "ArrowUp" ? at - 1 : key === "PageDown" ? at + Page : key === "PageUp" ? at - Page
        : key === "Home" ? 0 : key === "End" ? count - 1 : undefined;
    return to === undefined ? undefined : Math.max(0, Math.min(count - 1, to));
}

/**
 * The option what was typed goes to: the next one after `at` that begins with a letter, or, for several letters, the first from `at` on that begins with
 * them. Case doesn't count. `at` when none does.
 */
export function typedIn(labels: readonly string[], at: number, typed: string): number {
    const start = typed.length === 1 ? at + 1 : at;
    const wanted = typed.toLowerCase();
    for (let step = 0; step < labels.length; step++) {
        const index = (start + step) % labels.length;
        if (labels[index].toLowerCase().startsWith(wanted)) {
            return index;
        }
    }
    return at;
}
