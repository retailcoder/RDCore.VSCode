// A row of tabs over one panel, as the ARIA pattern: one stop of the Tab key, and the arrows, Home and End go to a tab and choose it.
import { el, icon, setAttributes } from "./dom";

/** What a tab is called, and the path of the icon before the name. */
export interface Title {
    readonly name: string;
    readonly icon: string;
}

export class Tabs<T extends string> {
    readonly element: HTMLElement;
    /** What the chosen tab shows: whoever owns the tabs fills it. */
    readonly panel = el("div", { class: "panel", role: "tabpanel", id: "tab-panel" });
    private readonly tabs: ReadonlyMap<T, HTMLButtonElement>;

    constructor(label: string, titles: Readonly<Record<T, Title>>, private readonly chosen: (tab: T) => void) {
        this.tabs = new Map((Object.entries(titles) as [T, Title][]).map(([name, title]) => {
            // the name is the tooltip and the accessible name too, for when the icons are all there is.
            const tab = el("button", { type: "button", class: "tab", role: "tab", id: `tab-${name}`, title: title.name, "aria-label": title.name, "aria-controls": "tab-panel" },
                icon(title.icon), el("span", {}, title.name));
            tab.addEventListener("click", () => chosen(name));
            return [name, tab];
        }));
        this.element = el("div", { class: "tabs", role: "tablist", "aria-label": label }, ...this.tabs.values());
        this.element.addEventListener("keydown", event => this.key(event));
        // once for each width the row gets, the first one too.
        new ResizeObserver(() => this.fitNames()).observe(this.element);
    }

    /** Whether a tab is there to choose. */
    offer(name: T, offered: boolean): void {
        const tab = this.tabs.get(name)!;
        if (tab.hidden === offered) {
            tab.hidden = !offered;
            this.fitNames();
        }
    }

    // the names when all of them are whole, else no name at all. They are measured showing: nothing is painted between the two changes.
    private fitNames(): void {
        const { element } = this;
        element.classList.remove("icons");
        element.classList.toggle("icons", element.scrollWidth > element.clientWidth);
    }

    select(name: T): void {
        for (const [other, tab] of this.tabs) {
            setAttributes(tab, { "aria-selected": String(other === name), tabindex: other === name ? 0 : -1 });
        }
        this.panel.setAttribute("aria-labelledby", `tab-${name}`);
        // the chosen tab's name is bolder, and so wider.
        this.fitNames();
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
