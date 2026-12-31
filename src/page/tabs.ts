// A row of tabs over one panel, as the ARIA pattern: one stop of the Tab key, and the arrows, Home and End go to a tab and choose it.
import { el, setAttributes } from "./dom";

export class Tabs<T extends string> {
    readonly element: HTMLElement;
    /** What the chosen tab shows: whoever owns the tabs fills it. */
    readonly panel = el("div", { class: "panel", role: "tabpanel", id: "tab-panel" });
    private readonly tabs: ReadonlyMap<T, HTMLButtonElement>;

    constructor(label: string, titles: Readonly<Record<T, string>>, private readonly chosen: (tab: T) => void) {
        this.tabs = new Map((Object.entries(titles) as [T, string][]).map(([name, title]) => {
            const tab = el("button", { type: "button", class: "tab", role: "tab", id: `tab-${name}`, title, "aria-controls": "tab-panel" }, title);
            tab.addEventListener("click", () => chosen(name));
            return [name, tab];
        }));
        this.element = el("div", { class: "tabs", role: "tablist", "aria-label": label }, ...this.tabs.values());
        this.element.addEventListener("keydown", event => this.key(event));
    }

    /** Whether a tab is there to choose. */
    offer(name: T, offered: boolean): void {
        this.tabs.get(name)!.hidden = !offered;
    }

    select(name: T): void {
        for (const [other, tab] of this.tabs) {
            setAttributes(tab, { "aria-selected": String(other === name), tabindex: other === name ? 0 : -1 });
        }
        this.panel.setAttribute("aria-labelledby", `tab-${name}`);
    }

    private key(event: KeyboardEvent): void {
        const shown = [...this.tabs].filter(([, tab]) => !tab.hidden);
        const at = shown.findIndex(([, tab]) => tab === event.target);
        const to = event.key === "ArrowRight" ? (at + 1) % shown.length : event.key === "ArrowLeft" ? (at + shown.length - 1) % shown.length
            : event.key === "Home" ? 0 : event.key === "End" ? shown.length - 1 : undefined;
        if (at >= 0 && to !== undefined && !event.ctrlKey && !event.altKey && !event.metaKey) {
            event.preventDefault();
            const [name, tab] = shown[to];
            this.chosen(name);
            tab.focus();
        }
    }
}
