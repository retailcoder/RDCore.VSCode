// The form designer's page: the platform's picture with a box over each control, the list of the controls, and the properties of the selection.
import "./designer.css";
import { type ControlId, type EditAction, type Bounds, type FormControl, type FormItself, type FromPage, type Move, type PageStrings, type PropertiesResult, type ShowResult, type ToPage, controlsOn, keyOf, renamedId, renamedMessage, tabNumber } from "../designer";
import { el, format, setAttributes } from "./dom";
import { Editing, setBox } from "./editing";
import { Folds } from "./folds";
import { EventList } from "./events";
import { ancestorsOf, byKey, withMoves } from "./layout";
import { PropertyList } from "./properties";

declare function acquireVsCodeApi(): { postMessage(message: FromPage): void; getState(): unknown; setState(state: unknown): void };

const editor = acquireVsCodeApi();
const strings = JSON.parse(document.getElementById("strings")!.textContent!) as PageStrings;

/** The page, and what it shows. */
export class Page {
    readonly strings = strings;
    readonly image = el("img", { alt: "", draggable: "false" });
    readonly surface = el("div", { class: "surface", role: "listbox", "aria-label": strings.controls, "aria-multiselectable": "true", tabindex: 0 }, this.image);
    readonly canvas = el("div", { class: "canvas" }, this.surface);
    readonly body = el("div", { class: "body" }, this.canvas);
    readonly folds = new Folds((group, folded) => this.post({ type: "fold", group, folded }));
    readonly events = new EventList(strings, (control, event) => this.post({ type: "handler", control, event }));
    readonly properties = new PropertyList(strings, (controls, property, value, font) => this.edit({ kind: "set", controls, property, value, font }),
        (control, newName) => this.rename(control, newName), this.folds);
    /** The controls on the form, back to front, and the form itself. */
    controls: readonly FormControl[] = [];
    form: FormItself | undefined;
    all: ReadonlyMap<string, FormControl> = new Map();
    /** The keys of the selected controls, the last chosen at the end; none is the form itself. */
    selection: string[] = [];
    readonly editing: Editing;

    private canCode = false;
    /** Whether each control's turn in the order of the Tab key is shown beside it. */
    tabOrder = false;

    // the last picture's controls, which an edit the platform refused goes back to: `controls` has the moves it was asked for already.
    private drawn: readonly FormControl[] = [];
    private drawnForm: FormItself | undefined;
    // a picture that came during a drag, or while an edit was on its way, waits: it would put the boxes back where they were.
    private holds = 0;
    private waiting: { version: number; result: ShowResult } | undefined;
    // the text's version after the last edit: a picture of the text before it is never shown.
    private newest = 0;
    private lastEdit = Date.now();
    // the edits of this page that have no answer yet: VS Code makes the page again after it hid it, and an older page's answers aren't its own.
    // each with how many times the selection had been chosen then: an edit selects nothing once the user has chosen since.
    private readonly asked = new Map<number, number>();
    private choices = 0;
    // what the last edit selects, once a picture has it.
    private toSelect: readonly string[] | undefined;
    // the rename of a control on its way: what is asked of the code meanwhile waits for the new name.
    private renaming: { readonly id: number; readonly from: ControlId; readonly later: FromPage[] } | undefined;
    // the platform's sentence about the last picture, and the refusal of a handler that may be over it.
    private pictureProblem: string | null = null;
    private refusal: string | undefined;

    private readonly boxes = new Map<string, HTMLElement>();
    private readonly problem = el("div", { class: "problem", role: "status" }, strings.drawing);
    private readonly errors = el("ul", { class: "errors", "aria-label": strings.errors });
    private readonly controlList = el("select", { id: "control-list" });
    private readonly pageList = el("select", { id: "page-list" });
    private readonly pageRow = el("div", { class: "field" }, el("label", { for: "page-list" }, strings.page), this.pageList);

    constructor() {
        this.pageRow.hidden = true;
        this.errors.hidden = true;
        this.surface.hidden = true;
        const lists = el("div", { class: "lists" },
            el("div", { class: "field" }, el("label", { for: "control-list" }, strings.control), this.controlList),
            this.events.element);
        this.body.append(el("aside", { class: "side", "aria-label": strings.properties },
            this.pageRow,
            this.properties.element));
        document.body.append(this.problem, this.errors, lists, this.body);

        this.controlList.addEventListener("change", () => this.choose(this.controlList.value ? [this.controlList.value] : []));
        this.controlList.addEventListener("keydown", event => {
            if (event.key === "F2") {
                event.preventDefault();
                this.askName();
            }
        });
        this.pageList.addEventListener("change", () => {
            const control = this.withPages();
            if (control) {
                this.post({ type: "page", control: control.control, page: this.pageList.selectedIndex });
            }
        });

        const state = editor.getState() as { selection?: string[]; tabOrder?: boolean } | undefined;
        this.selection = state?.selection ?? [];
        this.tabOrder = state?.tabOrder ?? false;
        this.editing = new Editing(this);
    }

    // what VS Code gives the page back when it makes it again.
    private keep(): void {
        editor.setState({ selection: this.selection, tabOrder: this.tabOrder });
    }

    showTabOrder(on: boolean): void {
        this.tabOrder = on;
        this.keep();
        this.editing.pressTabOrder(on);
        this.drawBoxes();
    }

    post(message: FromPage): void {
        if (this.renaming && (message.type === "edit" || message.type === "handler" || message.type === "rename")) {
            this.renaming.later.push(message);
            return;
        }
        if (message.type === "rename" && message.control) {
            this.renaming = { id: message.id, from: message.control, later: [] };
        }
        editor.postMessage(message);
    }

    /** The selected controls, as the last picture has them. */
    selected(): FormControl[] {
        return this.selection.map(key => this.all.get(key)).filter(control => control !== undefined);
    }

    idsOf(keys: readonly string[]): ControlId[] {
        return keys.map(key => this.all.get(key)?.control).filter(control => control !== undefined);
    }

    /** The form's client area, in the picture. */
    get formBounds(): Bounds {
        return this.form?.bounds ?? { left: 0, top: 0, width: this.image.width, height: this.image.height };
    }

    box(key: string): HTMLElement | undefined {
        return this.boxes.get(key);
    }

    /** Selects controls, none for the form, and asks for their properties; a control on a page that isn't shown has its page shown. */
    choose(keys: readonly string[], { reveal = true, focus = false } = {}): void {
        this.selection = [...keys];
        this.choices++;
        this.toSelect = undefined;
        this.keep();
        this.post({ type: "select", controls: this.idsOf(keys), reveal });
        const last = this.selected().at(-1);
        if (last && !last.isShown) {
            this.showPagesOf(last);
        }
        this.drawSelection();
        if (focus) {
            (last && last.isShown ? this.boxes.get(keyOf(last.control)) : this.surface)?.focus({ preventScroll: true });
        }
    }

    // asks for the page a control is on, and for the page each of its containers is on.
    private showPagesOf(control: FormControl): void {
        for (const inner of [control, ...ancestorsOf(control, this.all)]) {
            const container = inner.parent && this.all.get(keyOf(inner.parent));
            if (container && inner.page !== null && container.selectedPage !== inner.page) {
                this.post({ type: "page", control: container.control, page: inner.page });
            }
        }
    }

    /** Keeps what is shown until as many calls of release: a drag has begun, or an edit is on its way. */
    hold(): void {
        this.holds++;
    }

    release(): void {
        this.holds--;
        this.showWaiting();
    }

    shown(version: number, result: ShowResult): void {
        this.waiting = { version, result };
        this.showWaiting();
    }

    private showWaiting(): void {
        const { waiting } = this;
        if (waiting && this.holds === 0) {
            this.waiting = undefined;
            if (waiting.version >= this.newest) {
                this.show(waiting.result);
            }
        }
    }

    /** Asks the platform for an edit. What a move changes is shown at once. */
    edit(action: EditAction): void {
        this.hold();
        this.toSelect = undefined;
        if (action.kind === "place") {
            this.controls = withMoves(this.controls, action.moves);
            this.all = byKey(this.controls);
            const size = action.moves.find(move => move.control === null);
            if (size && this.form) {
                this.form = { ...this.form, bounds: { ...this.form.bounds, width: size.width, height: size.height } };
            }
        }
        this.asked.set(++this.lastEdit, this.choices);
        this.post({ type: "edit", id: this.lastEdit, action });
    }

    // a rename is answered as an edit: what is shown waits for it.
    private rename(control: ControlId | null, newName: string): void {
        this.hold();
        this.toSelect = undefined;
        this.asked.set(++this.lastEdit, this.choices);
        this.post({ type: "rename", id: this.lastEdit, control, newName });
    }

    /** Asks the editor's box for the new name of the selected control, or of the form. */
    askName(): void {
        if (this.canCode && this.selection.length <= 1) {
            const control = this.selected().at(-1)?.control ?? null;
            this.post({ type: "askName", control, name: this.properties.nameOf(this.idsOf(this.selection)) ?? control?.name ?? "" });
        }
    }

    /** A rename asked in the editor's box was done. */
    renamed(version: number, from: ControlId | null, to: ControlId | null): void {
        this.newest = Math.max(this.newest, version);
        if (from && to) {
            this.rekey(from, to);
        }
    }

    // a renamed control is the same control: its box, the selection, the lists and what is typed in them stay, under the new name.
    private rekey(from: ControlId, to: ControlId): void {
        const rename = (control: FormControl): FormControl =>
            ({ ...control, control: renamedId(control.control, from, to), parent: renamedId(control.parent, from, to) });
        const keys = new Map(this.controls.map(control => [keyOf(control.control), keyOf(rename(control).control)]));
        this.controls = this.controls.map(rename);
        this.drawn = this.drawn.map(rename);
        this.all = byKey(this.controls);
        this.selection = this.selection.map(key => keys.get(key) ?? key);
        for (const [key, box] of [...this.boxes]) {
            const now = keys.get(key) ?? key;
            if (now !== key) {
                this.boxes.delete(key);
                this.boxes.set(now, box);
                box.dataset.key = now;
            }
        }
        this.keep();
        this.properties.renamed(from, to);
        this.events.renamed(from, to);
        this.drawBoxes();
        this.drawList();
        this.drawSelection();
        // the platform is asked about the new name.
        this.post({ type: "select", controls: this.idsOf(this.selection), reveal: false });
    }

    /** Renaming by the context menu and F2, on a platform that renames. */
    enableCode(canCode: boolean): void {
        this.canCode = canCode;
        this.drawBoxes();
        this.drawSelection();
    }

    // what the editor's context menu goes by (package.json, webview/context).
    private markContext(): void {
        const context = this.canCode ? JSON.stringify({ webviewSection: "control", preventDefaultContextMenuItems: true }) : undefined;
        for (const element of [this.surface, ...this.boxes.values()]) {
            setAttributes(element, { "data-vscode-context": context });
        }
    }

    edited(id: number, version: number, select: readonly ControlId[], problem: string | null): void {
        const choices = this.asked.get(id);
        if (!this.asked.delete(id)) {
            return;
        }

        this.newest = Math.max(this.newest, version);
        if (problem) {
            this.controls = this.drawn;
            this.all = byKey(this.controls);
            this.form = this.drawnForm;
            this.place([]);
        }
        const renaming = this.renaming?.id === id ? this.renaming : undefined;
        if (renaming) {
            this.renaming = undefined;
            const to = problem ? undefined : select[0];
            if (to) {
                this.rekey(renaming.from, to);
            }
            for (const message of renaming.later) {
                this.post(to ? renamedMessage(message, renaming.from, to) : message);
            }
        } else if (!problem && id === this.lastEdit && choices === this.choices) {
            this.toSelect = select.map(keyOf);
        }
        // the last refusal's sentence goes, then a picture that waited says its own, and this edit's refusal comes last.
        this.say(null);
        this.release();
        if (problem) {
            this.say(problem);
        }
    }

    /** Draws the boxes where moves put them, with what is in a container that moves; no move puts each back in its place. */
    place(moves: readonly Move[]): void {
        const controls = withMoves(this.controls, moves);
        for (const control of controls) {
            const box = this.boxes.get(keyOf(control.control));
            if (box) {
                setBox(box, control.bounds);
            }
        }
        const last = this.selection.at(-1);
        this.editing.drawHandles(controls.find(control => keyOf(control.control) === last)?.bounds ?? moves.find(move => move.control === null));
    }

    /** Leaves the form for the list of its controls. */
    leave(): void {
        this.controlList.focus();
    }

    /** What came of going to a handler. A refusal goes once a later one works. */
    handled(problem: string | null): void {
        if (problem !== null) {
            this.refusal = problem;
            this.say(problem);
        } else if (this.refusal !== undefined && this.problem.textContent === this.refusal) {
            this.say(this.pictureProblem);
        }
    }

    private show(result: ShowResult): void {
        this.pictureProblem = result.problem;
        this.say(result.problem);
        this.errors.replaceChildren(...result.errors.map(({ range, message }) => {
            const button = el("button", { type: "button", class: "link" }, format(strings.errorAt, range.start.line + 1, message));
            button.addEventListener("click", () => this.post({ type: "openText", at: range.start }));
            return el("li", {}, button);
        }));
        this.errors.hidden = result.errors.length === 0;

        // a document that can't be drawn keeps the last picture, with the sentence above it.
        if (!result.picture) {
            return;
        }

        const { png, scale } = result.picture;
        const [width, height] = [result.picture.width / scale, result.picture.height / scale];
        this.image.src = `data:image/png;base64,${png}`;
        this.image.style.width = `${width}px`;
        this.image.style.height = `${height}px`;
        this.surface.style.width = `${width}px`;
        this.surface.style.height = `${height}px`;
        this.surface.hidden = false;
        const first = this.drawnForm === undefined;
        this.form = this.drawnForm = result.controls.find(control => control.control === null);
        this.controls = this.drawn = controlsOn(result.controls);
        this.all = byKey(this.controls);
        const kept = this.selection.filter(key => this.all.has(key));
        this.drawBoxes();
        this.drawList();
        const { toSelect } = this;
        this.toSelect = undefined;
        const isOther = toSelect !== undefined && (toSelect.length !== this.selection.length || toSelect.some(key => !this.selection.includes(key)));
        if (toSelect?.length && isOther && !this.properties.isTyping && toSelect.every(key => this.all.has(key))) {
            this.choose(toSelect, { focus: !this.properties.hasFocus });
        } else if (kept.length !== this.selection.length || (first && kept.length > 0)) {
            // a selection kept from before the page was made again is asked about, as one just chosen.
            this.choose(kept, { reveal: false });
        } else {
            this.drawSelection();
        }
    }

    say(problem: string | null): void {
        this.problem.textContent = problem ?? "";
        this.problem.hidden = !problem;
    }

    describe(controls: readonly ControlId[], result: PropertiesResult): void {
        // an answer about a control being renamed may not know it; the one asked under its new name follows.
        if (this.renaming && controls.some(control => control.name === this.renaming!.from.name)) {
            return;
        }
        // an answer about controls that are no longer the selection comes before the one that is.
        if (controls.map(keyOf).join("\n") !== this.idsOf(this.selection).map(keyOf).join("\n")) {
            return;
        }
        this.properties.show(controls, result);
    }

    private nameOf(control: FormControl): string {
        const name = `${keyOf(control.control)}, ${control.className}`;
        return control.standIn ? `${name}. ${control.standIn}` : name;
    }

    private drawBoxes(): void {
        const shown = this.controls.filter(control => control.isShown);
        const keys = new Set(shown.map(control => keyOf(control.control)));
        for (const [key, box] of this.boxes) {
            if (!keys.has(key)) {
                if (box === document.activeElement) {
                    this.surface.focus({ preventScroll: true });
                }
                box.remove();
                this.boxes.delete(key);
            }
        }

        let previous: Element = this.image;
        for (const control of shown) {
            const key = keyOf(control.control);
            let box = this.boxes.get(key);
            if (!box) {
                box = el("div", { class: "box", role: "option", tabindex: -1 });
                box.dataset.key = key;
                this.boxes.set(key, box);
            }
            const turn = this.tabOrder && this.canCode ? tabNumber(control) : undefined;
            const name = this.nameOf(control);
            setAttributes(box, { "aria-label": turn === undefined ? name : `${name}, ${format(strings.tabStop, turn)}`, title: name });
            box.replaceChildren(...(turn === undefined ? [] : [el("span", { class: "tab-index", "aria-hidden": "true" }, String(turn))]));
            box.classList.toggle("stand-in", control.standIn !== null);
            setBox(box, control.bounds);
            box.classList.toggle("thin", Math.min(control.bounds.width, control.bounds.height) < 8);
            if (previous.nextElementSibling !== box) {
                previous.after(box);
            }
            previous = box;
        }
        this.markContext();
    }

    private drawList(): void {
        this.controlList.replaceChildren(new Option(strings.form, ""), ...this.controls.map(control => {
            const key = keyOf(control.control);
            const depth = ancestorsOf(control, this.all).length;
            const name = `${"\u00a0\u00a0".repeat(depth)}${key} (${control.className})`;
            return new Option(control.isShown ? name : format(strings.notShown, name), key);
        }));
    }

    drawSelection(): void {
        const last = this.selection.at(-1);
        for (const [key, box] of this.boxes) {
            const selected = this.selection.includes(key);
            setAttributes(box, { "aria-selected": String(selected), tabindex: key === last ? 0 : -1 });
            box.classList.toggle("selected", selected);
            box.classList.toggle("last", key === last);
        }
        // one stop of the Tab key on the form: the last chosen control, or the form when that control isn't there.
        this.surface.tabIndex = last !== undefined && this.boxes.has(last) ? -1 : 0;
        this.surface.classList.toggle("selected", this.selection.length === 0);
        this.controlList.value = this.selection.length > 1 ? "" : (last ?? "");
        if (this.selection.length > 1) {
            this.controlList.selectedIndex = -1;
        }

        this.editing.drawHandles();
        this.events.of(this.selection.length > 1 ? undefined : (this.all.get(last ?? "")?.control ?? null));

        const control = this.withPages();
        this.pageRow.hidden = !control;
        if (control) {
            this.pageList.replaceChildren(...control.pages.map(page => new Option(page)));
            this.pageList.selectedIndex = control.selectedPage ?? -1;
        }
    }

    // the control whose pages the list of pages shows: the selected one, or the nearest container of it that has some.
    private withPages(): FormControl | undefined {
        const last = this.selected().at(-1);
        return last && [last, ...ancestorsOf(last, this.all)].find(control => control.pages.length > 0);
    }

    /** Selects the next shown control, or the one before. */
    walk(by: 1 | -1): void {
        const keys = this.controls.filter(control => control.isShown).map(control => keyOf(control.control));
        if (keys.length > 0) {
            const at = keys.indexOf(this.selection.at(-1) ?? "");
            this.choose([keys[at < 0 ? (by > 0 ? 0 : keys.length - 1) : (at + by + keys.length) % keys.length]], { focus: true });
        }
    }

    keyAt(target: EventTarget | null): string | undefined {
        return (target as HTMLElement | null)?.closest<HTMLElement>(".box")?.dataset.key;
    }
}

const page = new Page();

page.surface.addEventListener("click", event => {
    if (page.editing.tookClick() || (event.target as HTMLElement).dataset.handle) {
        return;
    }

    const key = page.keyAt(event.target);
    if (key === undefined) {
        page.choose([], { focus: true });
    } else if (event.ctrlKey || event.metaKey || event.shiftKey) {
        page.choose(page.selection.includes(key) ? page.selection.filter(other => other !== key) : [...page.selection, key], { focus: true });
    } else {
        page.choose([key], { focus: true });
    }
});
// a right click, or the context menu's key, is of the control it is on: that one is selected for the menu.
page.surface.addEventListener("contextmenu", event => {
    const key = page.keyAt(event.target);
    if (key === undefined) {
        page.choose([], { focus: true });
    } else if (page.selection.length !== 1 || page.selection[0] !== key) {
        page.choose([key], { focus: true });
    }
});
page.surface.addEventListener("keydown", event => {
    // a key that edits is the editing's, which hears it first.
    if (event.defaultPrevented) {
        return;
    }

    const by = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : undefined;
    if (by && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        page.walk(by);
    }
});

window.addEventListener("message", ({ data }: MessageEvent<ToPage>) => {
    switch (data.type) {
        case "platform":
            page.editing.enable(data.canEdit, data.canCode);
            page.events.enable(data.canCode);
            page.properties.enable(data.canEdit, data.canCode);
            page.enableCode(data.canCode);
            break;
        case "toolbox":
            page.editing.showToolbox(data.classes);
            break;
        case "shown":
            page.shown(data.version, data.result);
            break;
        case "edited":
            page.edited(data.id, data.version, data.select, data.problem);
            break;
        case "problem":
            page.say(data.problem);
            break;
        case "handled":
            page.handled(data.problem);
            break;
        case "folded":
            page.folds.set(data.groups);
            break;
        case "askRename":
            page.askName();
            break;
        case "renamed":
            page.renamed(data.version, data.from, data.select);
            break;
        case "events":
            page.events.show(data.control, data.result);
            break;
        case "properties":
            page.describe(data.controls, data.result);
            break;
        case "select":
            page.choose([keyOf(data.control)], { reveal: false });
            break;
    }
});

// a picture is drawn for the screen it is on: another scale, by a zoom or another screen, has it drawn again.
let scale = window.devicePixelRatio;
window.addEventListener("resize", () => {
    if (window.devicePixelRatio !== scale) {
        scale = window.devicePixelRatio;
        page.post({ type: "scale", scale });
    }
});
page.post({ type: "ready", scale });
