// The form designer's page: the platform's picture with a box over each control, the list of the controls, and the properties of the selection.
import "./designer.css";
import { type ControlId, type DesignerItems, type EditAction, type Bounds, type FormControl, type FormItself, type FromPage, type Move, type PageStrings, type Panels, type PanelTab, type PropertiesResult, type TextPosition, type ShowResult, type ToPage, DefaultPanels, NameProperty, controlsOn, isPanelId, keyOf, tabNumber, titleOf } from "../designer";
import { Border } from "./border";
import { el, format, setAttributes } from "./dom";
import { Editing, setBox } from "./editing";
import { Folds } from "./folds";
import { type ItemsDialog, type ItemsSoFar, askItems, newDialog } from "./itemsDialog";
import { GridDots } from "./grid";
import { EventList } from "./events";
import { Kept, keep, say } from "./keep";
import { ancestorsOf, byKey, withMoves } from "./layout";
import { NamesFrom, PropertiesLimits, ToolboxLimits, fit } from "./panels";
import { PropertyList } from "./properties";
import { Tabs } from "./tabs";
import { TabIcons } from "./tabIcons";

declare function acquireVsCodeApi(): { postMessage(message: FromPage): void; getState(): unknown; setState(state: unknown): void };

const editor = acquireVsCodeApi();
const strings = JSON.parse(document.getElementById("strings")!.textContent!) as PageStrings;

/** The items dialog that is open: whose items it has, and how far the user is with it. */
type OpenItems = ItemsSoFar & { readonly controls: readonly ControlId[]; readonly property: string };

/** What changes the form or its code: only a turn sends one. */
type Change = Extract<FromPage, { readonly type: "edit" | "rename" | "handler" | "askName" | "browse" }>;

/** An items dialog that sets its items, and hears what came of it. */
interface FromDialog {
    readonly was: DesignerItems;
    readonly answered: (problem: string | null) => boolean;
}

/** The turn of something the user did. It is the only way to change the form, and the page gives one to each thing the user does, in order. */
export interface Turn {
    /** Asks the platform for an edit. What a move changes is shown at once. */
    edit(action: EditAction, dialog?: FromDialog): void;
    rename(control: ControlId | null, newName: string): void;
    openHandler(control: ControlId | null, event: string | null): void;
    /** Has the editor ask for the file of a picture, in VS Code's dialog, and set it. */
    browse(controls: readonly ControlId[], property: string): void;
    /** Has the editor ask for a control's new name, in its box. */
    askName(control: ControlId | null): void;
    /** What was being done goes by an old picture now: it is done again, or something else is, on the next one and before the rest. */
    again(run?: (turn: Turn) => void): void;
}

/** Something the user did that has its turn to come. */
export interface Waiting {
    readonly run: (turn: Turn) => void;
    /** Whether it goes by where the controls are, and so by the picture of the latest text; what only names its controls waits for its turn alone. */
    readonly byPicture: boolean;
    /** How many times the selection had been chosen, and the version of the text in the picture, when the user did it. */
    readonly choices: number;
    readonly version: number;
    /** Where it takes the controls from where they are, when the page shows that at once. */
    readonly moves?: (all: ReadonlyMap<string, FormControl>) => readonly Move[];
    /** The user is still at it, with a key down. */
    isOpen?: boolean;
}

/** The page, and what it shows. */
export class Page {
    readonly strings = strings;
    readonly image = el("img", { alt: "", draggable: "false" });
    private readonly dots = new GridDots();
    readonly surface = el("div", { class: "surface", role: "listbox", "aria-label": strings.controls, "aria-multiselectable": "true", tabindex: 0 }, this.image, this.dots.element);
    readonly canvas = el("div", { class: "canvas" }, this.surface);
    readonly body = el("div", { class: "body" }, this.canvas);
    readonly folds = new Folds((group, folded) => this.post({ type: "fold", group, folded }));
    readonly events = new EventList(strings, (control, event) => this.inTurn(turn => turn.openHandler(control, event)));
    readonly properties = new PropertyList(strings, (controls, property, value, font) => this.inTurn(turn => turn.edit({ kind: "set", controls, property, value, font })),
        (control, newName) => this.inTurn(turn => turn.rename(control, newName)), this.folds, (controls, property, was) => {
            const name = controls.length === 1 ? titleOf(this.all.get(keyOf(controls[0]))!) : format(strings.severalControls, controls.length);
            return this.editItems({ controls, property, ...newDialog(format(strings.itemsOf, property, name), was) });
        }, (controls, property) => this.inTurn(turn => turn.browse(controls, property)));
    // the items dialog that is open, and what of it a page made again needs.
    private dialog: ItemsDialog | undefined;
    private openItems: OpenItems | undefined;
    readonly toolboxBorder = new Border(strings.toolboxWidth, "toolbox", ToolboxLimits, 1, width => this.widen("toolbox", width), () => this.keepWidth("toolbox"));
    private readonly sideBorder = new Border(strings.propertiesWidth, "side", PropertiesLimits, -1, width => this.widen("properties", width), () => this.keepWidth("properties"));
    private readonly tabs = new Tabs<PanelTab>(strings.properties, {
        category: { name: strings.byCategory, icon: TabIcons.category },
        name: { name: strings.byName, icon: TabIcons.name },
        events: { name: strings.events, icon: TabIcons.events },
    }, tab => {
        this.showTab(tab);
        this.post({ type: "panels", panels: { tab } });
    });
    private readonly side = el("aside", { class: "side", id: "side", "aria-label": strings.properties });
    private panels: Panels = DefaultPanels;
    /** The controls on the form, back to front, and the form itself. */
    controls: readonly FormControl[] = [];
    form: FormItself | undefined;
    all: ReadonlyMap<string, FormControl> = new Map();
    /** The keys of the selected controls, the last chosen at the end; none is the form itself. */
    selection: string[] = [];
    // a page has the names it kept itself, for a window loaded again, until its first picture; what the editor gives it are keys.
    private selectionByName = true;
    readonly editing: Editing;

    private canCode = false;
    /** Whether the platform has panels, which controls are dragged into. */
    canLayOut = false;
    // the version of the text the picture shows, none before the first, and the version since which its panels have had their numbers.
    private shownVersion = -1;
    private panelsFrom = 0;
    // the version of the text, as far as the editor has told.
    private textVersion = 0;
    // what the user did whose turn is to come, in its order.
    private waits: Waiting[] = [];
    private isGoingOn = false;
    // the controls the user deleted, until a picture has them again.
    private removed: readonly string[] = [];
    // the user leaves the designer once what waits is done.
    private isLeaving = false;
    // the last refusal, and the version of the text it was for.
    private refused: { version: number; problem: string } | undefined;
    /** Whether each control's turn in the order of the Tab key is shown beside it. */
    tabOrder = false;

    // the last picture's controls, which an edit the platform refused goes back to: `controls` has the moves it was asked for already.
    private drawn: readonly FormControl[] = [];
    private drawnForm: FormItself | undefined;
    // a picture that came during a drag, or while an edit was on its way, waits: it would put the boxes back where they were.
    private holds = 0;
    private waiting: { version: number; panelsFrom: number; result: ShowResult } | undefined;
    // the text's version after the last edit: a picture of the text before it is never shown.
    private newest = 0;
    private lastEdit = Date.now();
    // the edits of this page that have no answer yet: VS Code makes the page again after it hid it, and an older page's answers aren't its own.
    // each with how many times the selection had been chosen then: an edit selects nothing once the user has chosen since.
    private readonly asked = new Map<number, number>();
    // the user's own: what an edit selects is none of them.
    private choices = 0;
    // what the last edit selects, once a picture has it.
    private toSelect: readonly string[] | undefined;
    // who waits for the answer of an edit, such as a dialog.
    private readonly waiters = new Map<number, (problem: string | null) => boolean>();
    // the platform's sentence about the last picture, and the refusal of a handler that may be over it.
    private pictureProblem: string | null = null;
    private refusal: string | undefined;

    private readonly boxes = new Map<string, HTMLElement>();
    // what a drag moves now, or a drop until its picture.
    private moves: readonly Move[] = [];
    // the controls where their boxes are drawn: with those moves, and with the steps of the arrow keys that wait, that isn't where the picture has them.
    private placed: readonly FormControl[] = [];
    private readonly keptErrors = new Kept<{ readonly item: HTMLElement; at: TextPosition }>();
    private readonly keptOptions = new Kept<HTMLOptionElement>();
    private readonly problem = el("div", { class: "problem", role: "status" }, strings.drawing);
    private readonly errors = el("ul", { class: "errors", "aria-label": strings.errors });
    // the form's rename on its way, whose page takes no typing, and where a page opened by one goes on: on a property, or null for the drawing.
    private formRename: number | undefined;
    private resumeAt: string | null | undefined;

    private readonly controlList = el("select", { id: "control-list" });
    // what the list of controls says when several are selected.
    private readonly several = new Option("");
    private readonly pageList = el("select", { id: "page-list" });
    private readonly pageRow = el("div", { class: "field" }, el("label", { for: "page-list" }, strings.page), this.pageList);

    constructor() {
        this.pageRow.hidden = true;
        this.errors.hidden = true;
        this.surface.hidden = true;
        this.several.hidden = true;
        this.side.append(
            el("div", { class: "field" }, el("label", { for: "control-list" }, strings.control), this.controlList),
            this.pageRow,
            this.tabs.element,
            this.tabs.panel);
        this.body.append(this.sideBorder.element, this.side);
        document.body.append(this.problem, this.errors, this.body);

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

        const state = editor.getState() as { selection?: string[]; tabOrder?: boolean; items?: OpenItems } | undefined;
        this.openItems = state?.items;
        this.selection = state?.selection ?? [];
        this.tabOrder = state?.tabOrder ?? false;
        this.editing = new Editing(this);
        this.showPanels(DefaultPanels);
        this.properties.element.addEventListener("focusin", event => {
            const property = this.properties.nameAt(event.target);
            if (this.formRename !== undefined && property !== undefined) {
                this.post({ type: "place", property });
            }
        });
    }

    /** Shows the panels as the editor has kept them. */
    showPanels(panels: Panels): void {
        this.panels = panels;
        this.editing.showChoices(panels);
        this.showTab(panels.tab);
        this.layOut();
        this.drawGrid();
    }

    /** The dots over the picture. */
    get grid(): Node {
        return this.dots.element;
    }

    /** Keeps whether moves and sizes snap, or whether the grid's dots show. */
    keepGrid(choice: { snap: boolean } | { grid: boolean }): void {
        this.panels = { ...this.panels, ...choice };
        this.drawGrid();
        this.post({ type: "panels", panels: choice });
    }

    // on the picture that is shown, for a platform that edits: nothing snaps on another.
    private drawGrid(): void {
        this.dots.show(this.panels.grid && this.editing.enabled ? this.drawnForm : undefined, this.drawn);
    }

    private showTab(tab: PanelTab): void {
        this.panels = { ...this.panels, tab };
        // a platform that has no events keeps the tab the user had for one that does.
        const shown = tab === "events" && !this.canCode ? "category" : tab;
        this.tabs.offer("events", this.canCode);
        this.tabs.select(shown);
        if (shown !== "events") {
            this.properties.group(shown === "category");
        }
        const { element } = shown === "events" ? this.events : this.properties;
        if (!this.tabs.panel.contains(element)) {
            this.tabs.panel.replaceChildren(element);
        }
    }

    /** Gives the panels their widths, as far as the drawing leaves them the room. */
    layOut(): void {
        const { toolbox, properties } = fit(window.innerWidth, this.panels, this.editing.enabled);
        this.editing.toolbox.style.width = `${toolbox}px`;
        this.editing.toolbox.classList.toggle("icons", toolbox < NamesFrom);
        this.toolboxBorder.show(toolbox);
        this.side.style.width = `${properties}px`;
        this.sideBorder.show(properties);
    }

    private widen(panel: "toolbox" | "properties", width: number): void {
        // a width the drawing has no room for isn't kept.
        const fitted = fit(window.innerWidth, { ...this.panels, [panel]: width }, this.editing.enabled);
        this.panels = { ...this.panels, [panel]: fitted[panel] };
        this.layOut();
    }

    private keepWidth(panel: "toolbox" | "properties"): void {
        this.post({ type: "panels", panels: { [panel]: this.panels[panel] } });
    }

    /** Goes on from where the user was in the page before this one; the editor gives the selection when it has it. */
    resume(property: string | null, controls?: readonly ControlId[]): void {
        if (controls) {
            this.selection = controls.map(keyOf);
            this.selectionByName = false;
        }
        this.resumeAt = property;
        this.takeUp();
    }

    /**
     * Takes the focus back, on a property, on the drawing or in an open dialog, once what it goes to is there and VS Code has given the page the keyboard.
     */
    takeUp(): void {
        const { resumeAt, dialog } = this;
        // an open dialog has the keyboard, not what is behind it.
        if (dialog) {
            if (resumeAt === null && document.hasFocus()) {
                this.resumeAt = undefined;
                dialog.focus();
            }
            return;
        }
        if (resumeAt === undefined || this.surface.hidden) {
            return;
        }
        // the user has gone somewhere since.
        if (document.activeElement !== document.body) {
            this.resumeAt = undefined;
        } else if (resumeAt === null) {
            // a designer shown while the user is elsewhere takes nothing from them.
            if (document.hasFocus()) {
                this.resumeAt = undefined;
                this.focusSelection();
            }
        } else if (this.properties.goTo(resumeAt)) {
            this.resumeAt = undefined;
        }
    }

    // what VS Code gives the page back when it makes it again.
    private keep(): void {
        // a panel without a name has a number that may be another's by then.
        const selection = this.selection.filter(key => !isPanelId(this.all.get(key)?.control)).map(key => (this.all.has(key) ? titleOf(this.all.get(key)!) : key));
        editor.setState({ selection, tabOrder: this.tabOrder, items: this.openItems });
    }

    // the dialog of a collection's items, as far as the user is with it.
    private editItems(open: OpenItems): Promise<void> {
        const { controls, property, was } = open;
        const dialog = this.dialog = askItems(this.strings, open,
            (items, answered) => this.inTurn(turn => turn.edit({ kind: "set", controls, property, value: null, items }, { was, answered })),
            now => {
                this.openItems = now && { controls, property, ...now };
                this.keep();
            });
        this.resumeAt = null;
        this.takeUp();
        return dialog.closed.then(() => {
            this.dialog = undefined;
        });
    }

    /** Opens again the dialog that was open in the page before this one; closing it takes the user to its property. */
    reopen(): void {
        const open = this.openItems;
        if (open) {
            void this.editItems(open).then(() => this.resume(open.property));
        }
    }

    showTabOrder(on: boolean): void {
        this.tabOrder = on;
        this.keep();
        this.editing.pressTabOrder(on);
        this.drawBoxes();
    }

    /** Tells the editor something that changes neither the form nor its code: a change takes a turn. */
    post(message: Exclude<FromPage, Change>): void {
        editor.postMessage(message);
    }

    /** The selected controls, as the last picture has them. */
    selected(): FormControl[] {
        return this.controlsOf(this.selection);
    }

    private controlsOf(keys: readonly string[], all = this.all): FormControl[] {
        return keys.map(key => all.get(key)).filter(control => control !== undefined);
    }

    // whether a key is still that of the same control as in the picture of an older version: a panel's number may be another's.
    private isStill(key: string, version: number): boolean {
        return this.all.has(key) && (version >= this.panelsFrom || !isPanelId(this.all.get(key)!.control));
    }

    /** The selected controls for an action that may wait: those the last edit selects, or those there are now once the user has chosen others. */
    meant(): (all?: ReadonlyMap<string, FormControl>) => FormControl[] {
        const { choices, selection, shownVersion } = this;
        return all => this.controlsOf(choices === this.choices ? this.selection : selection.filter(key => this.isStill(key, shownVersion)), all);
    }

    /** The user holds on to what is selected: an edit on its way selects nothing else. */
    chosen(): void {
        this.choices++;
        this.toSelect = undefined;
    }

    /** Whether the picture is that of the latest text, with no edit unanswered: what goes by where the controls are waits until it is. */
    get isCurrent(): boolean {
        return this.asked.size === 0 && !this.editing.dropping.isHeld && this.shownVersion === this.textVersion;
    }

    get isWaiting(): boolean {
        return this.waits.length > 0;
    }

    /** Does what goes by the picture, in its turn: now, or on the picture of the latest text once it is there. */
    whenCurrent(run: Waiting["run"], more?: Pick<Waiting, "moves" | "isOpen">): Waiting {
        return this.wait({ run, byPicture: true, choices: this.choices, version: this.shownVersion, ...more });
    }

    /** Does what goes by no place, in its turn: at once, when nothing the user did before waits. */
    inTurn(run: Waiting["run"]): void {
        this.wait({ run, byPicture: false, choices: this.choices, version: this.shownVersion });
    }

    private wait(waiting: Waiting): Waiting {
        this.endLast();
        this.waits.push(waiting);
        this.goOn();
        // its turn may have come already.
        if (waiting.moves && this.isWaiting) {
            this.redraw();
        }
        return waiting;
    }

    /** The user has done the last thing that waits. */
    endLast(): void {
        const last = this.waits.at(-1);
        if (last?.isOpen) {
            last.isOpen = false;
            this.goOn();
        }
    }

    /** Whether what the user does now can be added to something that waits: it is the last, and the user has chosen no other control since. */
    canJoin(waiting: Waiting): boolean {
        return this.waits.at(-1) === waiting && waiting.choices === this.choices;
    }

    private isReady({ isOpen, byPicture }: Waiting): boolean {
        return !isOpen && (byPicture ? this.isCurrent : !this.editing.dropping.isHeld);
    }

    private turnOf(waiting: Waiting): Turn {
        const send = (change: Change) => editor.postMessage(change);
        return {
            edit: (action, dialog) => this.edit(waiting, action, dialog),
            rename: (control, newName) => this.rename(waiting, control, newName),
            openHandler: (control, event) => send({ type: "handler", control, event }),
            browse: (controls, property) => send({ type: "browse", controls, property, version: waiting.version }),
            askName: control => send({ type: "askName", control }),
            again: (run = waiting.run) => {
                this.waits.unshift({ ...waiting, run });
                this.goOn();
            },
        };
    }

    private goOn(): void {
        if (this.isGoingOn) {
            return;
        }
        this.isGoingOn = true;
        while (this.isWaiting && this.isReady(this.waits[0])) {
            const next = this.waits.shift()!;
            this.attempt(() => next.run(this.turnOf(next)));
        }
        this.isGoingOn = false;
        // what the page shows already isn't said to wait.
        this.editing.showWait(this.waits.some(({ moves }) => !moves));
        if (this.isWaiting && !this.isCurrent && this.asked.size === 0) {
            this.post({ type: "picture" });
        }
        if (this.isLeaving && !this.isWaiting && !this.editing.dropping.isHeld) {
            this.isLeaving = false;
            this.post({ type: "committed" });
        }
    }

    /** Does something the user asked for. What fails is said, with the boxes where the controls still are, and what comes after it is done. */
    attempt(run: () => void): void {
        try {
            run();
        } catch (error) {
            console.error(error);
            this.say(format(this.strings.actionFailed, (error as Error).message));
            this.redraw();
        }
    }

    /** Gives up what waits, a drag that has yet to begin among it. */
    giveUp(): void {
        this.editing.gaveUp();
        this.leaveOut(this.waits);
    }

    // no picture comes: what goes by one is given up, and a value is still set.
    private giveUpPicture(): void {
        this.editing.gaveUp();
        this.leaveOut(this.waits.filter(({ byPicture }) => byPicture));
    }

    /** Takes back the last thing the user did, which waits. */
    takeBack(): void {
        this.leaveOut(this.waits.slice(-1));
    }

    private leaveOut(out: readonly Waiting[]): void {
        this.waits = this.waits.filter(waiting => !out.includes(waiting));
        if (out.some(({ moves }) => moves)) {
            this.redraw();
        }
        // the list of properties has a value that isn't set: it is asked for what the text says.
        if (out.some(({ byPicture }) => !byPicture)) {
            this.post({ type: "select", controls: this.idsOf(this.selection), reveal: false });
        }
        this.goOn();
    }

    /** Says that an action can't be done on the text there is now, unless it was for controls that the user has deleted. */
    refuse(keys: readonly string[]): void {
        if (keys.length > 0 && keys.every(key => this.removed.includes(key))) {
            return;
        }
        this.refused = { version: this.textVersion, problem: strings.textChanged };
        this.say(strings.textChanged);
    }

    /** The user is about to leave: what was typed is entered, and what waits is done first. */
    commit(): void {
        // a text field enters what it has as it loses the focus, which it gets back.
        const field = document.activeElement;
        if (field instanceof HTMLInputElement) {
            field.blur();
            field.focus();
        }
        this.endLast();
        this.isLeaving = true;
        this.goOn();
    }

    /** The editor has another text. */
    textChanged(version: number): void {
        this.textVersion = Math.max(this.textVersion, version);
        this.editing.textChanged();
    }

    /** The platform gave no picture, and the editor has stopped asking for one: the next action that waits has it ask again. */
    notShown(problem: string): void {
        this.say(problem);
        // an edit on its way has its own picture to come.
        if (this.asked.size === 0) {
            this.editing.dropping.settled();
            this.giveUpPicture();
        }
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

    /** A control, with its bounds where the user sees its box. */
    seen(key: string): FormControl | undefined {
        return this.placed.find(({ control }) => keyOf(control) === key);
    }

    /** Selects controls, none for the form, and asks for their properties; a control on a page that isn't shown has its page shown. */
    choose(keys: readonly string[], { reveal = true, focus = false, isByUser = true } = {}): void {
        this.selection = [...keys];
        if (isByUser) {
            this.chosen();
        }
        this.keep();
        this.post({ type: "select", controls: this.idsOf(keys), reveal });
        const last = this.selected().at(-1);
        if (last && !last.isShown) {
            this.showPagesOf(last);
        }
        this.drawSelection();
        if (focus) {
            this.focusSelection();
        }
    }

    // the last chosen control's box, or the drawing when that control isn't there.
    private focusSelection(): void {
        const last = this.selected().at(-1);
        (last && last.isShown ? this.boxes.get(keyOf(last.control)) : this.surface)?.focus({ preventScroll: true });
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

    shown(version: number, panelsFrom: number, result: ShowResult): void {
        this.waiting = { version, panelsFrom, result };
        this.showWaiting();
    }

    private showWaiting(): void {
        const { waiting } = this;
        if (waiting && this.holds === 0) {
            this.waiting = undefined;
            if (waiting.version >= this.newest) {
                this.show(waiting);
            }
        }
        this.goOn();
    }

    // sends a change that the editor answers (edited). It is sent before the page holds its picture for the answer: where it can't be sent, none comes.
    private ask(choices: number, change: { readonly type: "edit" | "rename"; readonly id: number } & Change): void {
        editor.postMessage(change);
        this.lastEdit = change.id;
        this.asked.set(change.id, choices);
        this.hold();
        this.toSelect = undefined;
    }

    private edit({ choices, byPicture, version }: Waiting, action: EditAction, dialog?: FromDialog): void {
        // the text its places are of, or the one that has the numbers of the panels it names.
        this.ask(choices, { type: "edit", id: this.lastEdit + 1, action, version: byPicture ? this.shownVersion : version, was: dialog?.was });
        if (action.kind === "place") {
            this.controls = withMoves(this.controls, action.moves);
            this.all = byKey(this.controls);
            const size = action.moves.find(move => move.control === null);
            if (size && this.form) {
                this.form = { ...this.form, bounds: { ...this.form.bounds, width: size.width, height: size.height } };
            }
        }
        if (action.kind === "delete") {
            this.removed = [...this.removed, ...action.controls.map(keyOf)];
        }
        if (dialog) {
            this.waiters.set(this.lastEdit, dialog.answered);
        }
    }

    // a rename is answered as an edit: what is shown waits for it.
    private rename(waiting: Waiting, control: ControlId | null, newName: string): void {
        // a panel that has no name isn't in the code: its first name is a property like another.
        if (isPanelId(control)) {
            this.edit(waiting, { kind: "set", controls: [control!], property: NameProperty, value: newName });
            return;
        }
        this.ask(waiting.choices, { type: "rename", id: this.lastEdit + 1, control, newName });
        // VS Code opens another page for a form under its new name: what is typed here until then would be lost.
        if (control === null) {
            this.formRename = this.lastEdit;
            this.properties.hold(true);
            this.say(strings.renamingForm);
            this.post({ type: "place", property: NameProperty });
        }
    }

    /** Asks the editor's box for the new name of the selected control, or of the form. */
    askName(): void {
        if (this.canCode && this.selection.length <= 1) {
            const control = this.selected().at(-1)?.control ?? null;
            if (isPanelId(control)) {
                this.properties.goTo(NameProperty);
            } else {
                this.inTurn(turn => turn.askName(control));
            }
        }
    }

    /** Renaming by the context menu and F2, on a platform that renames. */
    enableCode(canCode: boolean): void {
        this.canCode = canCode;
        this.showTab(this.panels.tab);
        this.drawBoxes();
        this.drawSelection();
        this.drawGrid();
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

        if (id === this.formRename) {
            this.formRename = undefined;
            this.properties.hold(false);
        }
        this.newest = Math.max(this.newest, version);
        this.textVersion = Math.max(this.textVersion, version);
        this.refused = problem ? { version, problem } : undefined;
        if (problem) {
            this.controls = this.drawn;
            this.all = byKey(this.controls);
            this.form = this.drawnForm;
            this.place([]);
        }
        // a refused drop goes back, and one that changed nothing has no new picture to wait for.
        if (problem || version === this.shownVersion) {
            this.editing.dropping.settled();
        }
        if (!problem && id === this.lastEdit && choices === this.choices) {
            this.toSelect = select.map(keyOf);
        }
        // the last refusal's sentence goes, then a picture that waited says its own, and this edit's refusal comes last.
        this.say(null);
        this.release();
        // a dialog that is still open says its refusal itself.
        const inDialog = this.waiters.get(id)?.(problem) ?? false;
        this.waiters.delete(id);
        if (problem && !inDialog) {
            this.say(problem);
        }
    }

    /** Draws the boxes where moves put them, with what is in a container that moves; no move puts each back in its place. */
    place(moves: readonly Move[]): void {
        this.moves = moves;
        this.redraw();
    }

    // where the controls are, with what a drag moves, and then with the steps that wait.
    private ahead(): readonly FormControl[] {
        return this.waits.reduce((controls, { moves }) => (moves ? withMoves(controls, moves(byKey(controls))) : controls), withMoves(this.controls, this.moves));
    }

    /** Draws the boxes where the controls are now: a step was added to those that wait, or they were sent. */
    redraw(): void {
        const controls = this.placed = this.ahead();
        for (const control of controls) {
            const box = this.boxes.get(keyOf(control.control));
            if (box) {
                setBox(box, control.bounds);
            }
        }
        const last = this.selection.at(-1);
        this.editing.drawHandles(controls.find(control => keyOf(control.control) === last)?.bounds ?? this.moves.find(move => move.control === null));
    }

    /** Leaves the form for the list of its controls. */
    leave(): void {
        this.controlList.focus();
    }

    /** The user is back: the editor shows the form again, unless they are dragging or typing. */
    lookAgain(): void {
        if (!this.editing.isBusy && !this.properties.isTyping) {
            this.post({ type: "look" });
        }
    }

    /** A picture the user chose isn't set: the reason stays until another text has its picture. */
    pictureRefused(version: number, problem: string): void {
        this.refused = { version, problem };
        this.say(problem);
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

    private show({ version, panelsFrom, result }: NonNullable<Page["waiting"]>): void {
        this.textVersion = Math.max(this.textVersion, version);
        this.pictureProblem = result.problem;
        // the picture of the text an edit was refused for doesn't take the reason away.
        this.say(result.problem ?? (this.refused && version <= this.refused.version ? this.refused.problem : null));
        const take = this.keptErrors.draw();
        keep(this.errors, result.errors.map(({ range, message }) => {
            const text = format(strings.errorAt, range.start.line + 1, message);
            const error = take(text, () => {
                const button = el("button", { type: "button", class: "link" }, text);
                const made = { item: el("li", {}, button), at: range.start };
                button.addEventListener("click", () => this.post({ type: "openText", at: made.at }));
                return made;
            });
            error.at = range.start;
            return error.item;
        }));
        this.errors.hidden = result.errors.length === 0;

        // a document that can't be drawn keeps the last picture, with the sentence above it.
        if (!result.picture) {
            this.editing.dropping.settled();
            // nothing waits for a picture that the text there is doesn't have.
            if (version === this.textVersion) {
                this.giveUpPicture();
            }
            return;
        }

        const before = this.shownVersion;
        this.shownVersion = version;
        this.panelsFrom = panelsFrom;
        const { png, scale } = result.picture;
        const [width, height] = [result.picture.width / scale, result.picture.height / scale];
        this.image.src = `data:image/png;base64,${png}`;
        this.image.style.width = `${width}px`;
        this.image.style.height = `${height}px`;
        this.surface.style.width = `${width}px`;
        this.surface.style.height = `${height}px`;
        this.surface.hidden = false;
        this.editing.dropping.settledWith(this.image);
        const first = this.drawnForm === undefined;
        this.form = this.drawnForm = result.controls.find(control => control.control === null);
        this.controls = this.drawn = controlsOn(result.controls);
        this.all = byKey(this.controls);
        this.removed = this.removed.filter(key => !this.all.has(key));
        const kept = first && this.selectionByName
            ? this.selection.map(name => this.controls.find(control => titleOf(control) === name)).filter(control => control !== undefined).map(control => keyOf(control.control))
            : this.selection.filter(key => this.isStill(key, before));
        this.drawBoxes();
        this.drawGrid();
        this.drawList();
        const { toSelect } = this;
        this.toSelect = undefined;
        // a panel without a name may have got the number back that it had, which says nothing by itself.
        const isOther = toSelect !== undefined && (toSelect.length !== kept.length || toSelect.some(key => !kept.includes(key)));
        if (toSelect?.length && isOther && !this.properties.isTyping && toSelect.every(key => this.all.has(key))) {
            this.choose(toSelect, { focus: !this.side.contains(document.activeElement), isByUser: false });
        } else if (kept.length !== this.selection.length || (first && kept.length > 0)) {
            // a selection kept from before the page was made again is asked about, as one just chosen.
            this.choose(kept, { reveal: false, isByUser: false });
        } else {
            this.keep();
            this.drawSelection();
        }
        this.takeUp();
    }

    say(problem: string | null): void {
        this.problem.textContent = problem ?? "";
        this.problem.hidden = !problem;
    }

    describe(controls: readonly ControlId[], result: PropertiesResult): void {
        // an answer about controls that are no longer the selection comes before the one that is.
        if (controls.map(keyOf).join("\n") !== this.idsOf(this.selection).map(keyOf).join("\n")) {
            return;
        }
        this.properties.show(controls, result);
        this.takeUp();
    }

    private nameOf(control: FormControl): string {
        const name = isPanelId(control.control) ? titleOf(control) : `${titleOf(control)}, ${control.className}`;
        return control.standIn ? `${name}. ${control.standIn}` : name;
    }

    private drawBoxes(): void {
        this.moves = [];
        this.placed = this.ahead();
        const shown = this.placed.filter(control => control.isShown);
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

        const focused = document.activeElement as HTMLElement | null;
        let previous: Element = this.dots.element;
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
            const badge = box.querySelector(".tab-index");
            if (turn === undefined) {
                badge?.remove();
            } else if (badge) {
                say(badge, String(turn));
            } else {
                box.append(el("span", { class: "tab-index", "aria-hidden": "true" }, String(turn)));
            }
            box.classList.toggle("stand-in", control.standIn !== null);
            setBox(box, control.bounds);
            markArranger(box, control.isPanel ?? false);
            box.classList.toggle("thin", !control.isPanel && Math.min(control.bounds.width, control.bounds.height) < 8);
            if (previous.nextElementSibling !== box) {
                previous.after(box);
            }
            previous = box;
        }
        // a box that goes elsewhere in the order of the form loses the keyboard, and the arrow keys with it.
        if (focused?.classList.contains("box") && focused !== document.activeElement && this.surface.contains(focused)) {
            focused.focus({ preventScroll: true });
        }
        this.markContext();
    }

    // an option that stays keeps its element, so that the list the user has open stays as it is.
    private drawList(): void {
        const take = this.keptOptions.draw();
        const option = (key: string, name: string): HTMLOptionElement => {
            const made = take(key, () => new Option(name, key));
            say(made, name);
            return made;
        };
        const options = [option("", strings.form), ...this.controls.map(control => {
            const depth = ancestorsOf(control, this.all).length;
            const title = isPanelId(control.control) ? titleOf(control) : `${titleOf(control)} (${control.className})`;
            const name = `${"\u00a0\u00a0".repeat(depth)}${title}`;
            return option(keyOf(control.control), control.isShown ? name : format(strings.notShown, name));
        })];
        keep(this.controlList, this.selection.length > 1 ? [...options, this.several] : options);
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
        if (this.selection.length > 1) {
            say(this.several, format(strings.severalControls, this.selection.length));
            if (this.several.parentElement !== this.controlList) {
                this.controlList.append(this.several);
            }
            this.controlList.selectedIndex = this.controlList.options.length - 1;
        } else {
            this.several.remove();
            this.controlList.value = last ?? "";
        }

        this.editing.drawHandles();
        // a name the list cuts is whole in its tooltip.
        this.controlList.title = this.controlList.options[this.controlList.selectedIndex]?.textContent ?? "";
        this.events.of(this.selection.length > 1 ? undefined : (this.all.get(last ?? "")?.control ?? null));

        const control = this.withPages();
        this.pageRow.hidden = !control;
        if (control) {
            const options = [...this.pageList.options];
            keep(this.pageList, control.pages.map((page, at) => {
                const option = options[at] ?? new Option(page);
                say(option, page);
                return option;
            }));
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

// a panel's box takes the mouse on its four edges only: its empty places are those of what holds it.
function markArranger(box: HTMLElement, isArranger: boolean): void {
    if (box.classList.contains("arranger") !== isArranger) {
        box.classList.toggle("arranger", isArranger);
        if (isArranger) {
            box.append(...["top", "right", "bottom", "left"].map(side => el("div", { class: `edge ${side}` })));
        } else {
            box.querySelectorAll(".edge").forEach(edge => edge.remove());
        }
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
        case "commit":
            page.commit();
            break;
        case "platform":
            page.canLayOut = data.canLayOut ?? false;
            page.editing.enable(data.canEdit, data.canCode);
            page.properties.enable(data.canEdit, data.canCode);
            page.enableCode(data.canCode);
            page.layOut();
            break;
        case "toolbox":
            page.editing.showToolbox(data.classes);
            break;
        case "windowBack":
            page.lookAgain();
            break;
        case "shown":
            page.shown(data.version, data.panelsFrom ?? 0, data.result);
            break;
        case "changed":
            page.textChanged(data.version);
            break;
        case "slots":
            page.editing.dropping.answered(data.id, data.result);
            break;
        case "edited":
            page.edited(data.id, data.version, data.select, data.problem);
            break;
        case "problem":
            page.say(data.problem);
            break;
        case "pictureRefused":
            page.pictureRefused(data.version, data.problem);
            break;
        case "notShown":
            page.notShown(data.problem);
            break;
        case "handled":
            page.handled(data.problem);
            break;
        case "folded":
            page.folds.set(data.groups);
            break;
        case "panels":
            page.showPanels(data.panels);
            break;
        case "resume":
            page.resume(data.property, data.controls);
            break;
        case "askRename":
            page.askName();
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
    page.layOut();
    if (window.devicePixelRatio !== scale) {
        scale = window.devicePixelRatio;
        page.post({ type: "scale", scale });
    }
});
window.addEventListener("focus", () => {
    page.takeUp();
    page.lookAgain();
});
page.post({ type: "ready", scale });
page.reopen();
