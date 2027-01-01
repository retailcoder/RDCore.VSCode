// Editing on the page: moves and sizes by mouse and keys, the toolbox, delete. The page moves boxes by itself while the user drags; the platform is
// asked once, when they let go, and decides what the text becomes.
import { type Bounds, type ControlId, type EditAction, type FormControl, type Move, type Panels, type Side, type ToolboxClass, isPanelId, keyOf } from "../designer";
import { BarIcons } from "./barIcons";
import { el, icon, setAttributes } from "./dom";
import { takeable } from "./drops";
import { type Spot, Dropping } from "./dropping";
import { Kept, keep } from "./keep";
import { type Handle, type Point, type Tap, GridSize, Handles, ancestorsOf, boxBetween, containerAt, drawnIn, has, heldAt, movable, moved, originFor, originOf, resized, snap, stepped, touched } from "./layout";
import type { Page, Turn, Waiting } from "./main";

// how far the mouse goes before a press is a drag.
const DragDistance = 4;

// the least height, or width, of a control that has handles in the middle of its long sides.
const MiddleHandles = 12;

/** What a drag does: called with the distance from where it began. */
interface Drag {
    move(by: Point, event: PointerEvent): void;
    drop(by: Point, event: PointerEvent): void;
    /** Puts back what the drag showed. */
    end(): void;
}

/** The mouse is down, from a point: once it is a drag, that starts on the picture of the latest text, and only then reads where the controls are. */
interface Press {
    readonly from: Point;
    /** What was selected then. */
    readonly keys: readonly string[];
    /** Nothing, when what the mouse was pressed on is gone. */
    start(turn: Turn): Drag | undefined;
    /** Where the mouse is, or was let go. */
    last: PointerEvent;
    isDrag?: boolean;
    isUp?: boolean;
    isGivenUp?: boolean;
}

/** Taps of the arrow keys that are one change of the form: those of one selection that wait for the same turn, and all move it or all resize it. */
interface Steps {
    readonly isResize: boolean;
    readonly taps: (Tap & { readonly side: Side })[];
    readonly waiting: Waiting;
}

export class Editing {
    private canEdit = false;
    private canCode = false;
    private snapping = true;
    private armed: ToolboxClass | undefined;
    private press: Press | undefined;
    // does again what goes by the picture now, a drag or a click with a tool.
    private again = () => {};
    private drag: Drag | undefined;
    private dragging = false;
    // the control the mouse was pressed on: its handles may be under the mouse by the time the click ends.
    private pressedOn: string | undefined;
    // the last steps of the arrow keys.
    private steps: Steps | undefined;

    private readonly tools = el("div", { class: "tools" });
    private readonly keptTools = new Kept<HTMLButtonElement>();
    private readonly keptGroups = new Kept<HTMLElement>();
    readonly toolbox: HTMLElement;
    private readonly toolbar: HTMLElement;
    private readonly deleteButton: HTMLButtonElement;
    private readonly tabButton: HTMLButtonElement;
    private readonly snapButton: HTMLButtonElement;
    private readonly gridButton: HTMLButtonElement;
    private readonly handles = el("div", { class: "handles", "aria-hidden": "true" }, ...Handles.map(handle => {
        const element = el("div", { class: `handle ${handle}` });
        element.dataset.handle = handle;
        return element;
    }));
    private readonly rubber = el("div", { class: "rubber" });
    private readonly measure = el("div", { class: "measure" });
    private readonly waitingText = el("span", { class: "waiting-text", role: "status" });
    private readonly ghost = el("div", { class: "ghost" });
    readonly dropping: Dropping;

    constructor(private readonly page: Page) {
        const { strings, surface } = page;
        this.deleteButton = this.button(BarIcons.delete, strings.delete, () => this.delete());
        this.tabButton = this.button(BarIcons.tabOrder, strings.tabOrder, () => page.showTabOrder(!pressed(this.tabButton)));
        press(this.tabButton, page.tabOrder);
        this.snapButton = this.button(BarIcons.snap, strings.snap, () => {
            this.snapping = !this.snapping;
            press(this.snapButton, this.snapping);
            page.keepGrid({ snap: this.snapping });
        });
        press(this.snapButton, this.snapping);
        this.gridButton = this.button(BarIcons.grid, strings.showGrid, () => {
            const grid = !pressed(this.gridButton);
            press(this.gridButton, grid);
            page.keepGrid({ grid });
        });
        press(this.gridButton, true);
        this.toolbar = el("div", { class: "toolbar", role: "toolbar", "aria-label": strings.designer },
            this.deleteButton,
            el("span", { class: "separator", role: "separator", "aria-orientation": "vertical" }),
            this.tabButton,
            el("span", { class: "group" }, this.snapButton, this.gridButton),
            this.waitingText);
        this.toolbox = el("aside", { class: "toolbox", id: "toolbox", "aria-label": strings.toolbox }, el("h2", {}, strings.toolbox), this.tools);

        this.dropping = new Dropping(page, () => this.grid, (at, text, isRefused) => {
            this.measure.classList.toggle("refused", isRefused);
            this.measure.hidden = text === undefined;
            if (text !== undefined) {
                this.say(at, text);
            }
        });
        surface.append(this.handles, this.rubber, this.measure);
        document.body.append(this.ghost);
        for (const element of [this.rubber, this.measure, this.ghost]) {
            element.hidden = true;
        }

        surface.addEventListener("pointerdown", event => this.pressed(event));
        surface.addEventListener("dblclick", event => {
            if (this.canCode && !(event.target as HTMLElement).dataset.handle) {
                this.openHandler();
            }
        });
        surface.addEventListener("keydown", event => this.key(event), { capture: true });
        surface.addEventListener("keyup", () => page.endLast());
        surface.addEventListener("focusout", () => page.endLast());
        // a press with a drag under way: its release never came here, as when VS Code lost the mouse meanwhile.
        window.addEventListener("pointerdown", () => this.press && this.cancel(), { capture: true });
        window.addEventListener("pointermove", event => this.pointerMoved(event));
        window.addEventListener("pointerup", event => this.released(event));
        window.addEventListener("pointercancel", () => this.cancel());
        window.addEventListener("keydown", event => {
            // an open dialog takes its keys itself.
            if ((event.target as HTMLElement).closest?.("dialog")) {
                return;
            }
            // what waits isn't in the text yet, whose last change VS Code would undo.
            const isUndo = (event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === "z";
            if (isUndo && (page.isWaiting || this.dropping.isHeld)) {
                event.preventDefault();
                event.stopPropagation();
                if (page.isWaiting) {
                    page.takeBack();
                } else {
                    this.dropping.cancel();
                }
            } else if (event.key === "Escape" && (this.press || this.armed || this.dropping.isHeld || page.isWaiting)) {
                event.preventDefault();
                event.stopPropagation();
                page.giveUp();
                this.cancelAll();
                this.arm(undefined);
            }
        }, { capture: true });
        this.enable(false, false);
    }

    get enabled(): boolean {
        return this.canEdit;
    }

    /** Shows the tools on a platform that edits, and nothing of them on one that doesn't. */
    enable(canEdit: boolean, canCode: boolean): void {
        this.canEdit = canEdit;
        this.canCode = canCode;
        this.tabButton.hidden = !canCode;
        if (canEdit) {
            // put in once: taken out and put back, what the user is pressing there would lose its click.
            if (!document.body.contains(this.toolbar)) {
                document.body.prepend(this.toolbar);
                this.page.body.prepend(this.toolbox, this.page.toolboxBorder.element);
            }
        } else {
            this.cancelAll();
            this.toolbar.remove();
            this.toolbox.remove();
            this.page.toolboxBorder.element.remove();
        }
        const { keys, codeKeys, layoutKeys } = this.page.strings;
        this.page.surface.setAttribute("aria-description", canEdit ? [keys, ...(canCode ? [codeKeys] : []), ...(this.page.canLayOut ? [layoutKeys] : [])].join(" ") : "");
        this.drawHandles();
    }

    /** Shows the two toggles of the grid as the editor has kept them. */
    showChoices({ snap, grid }: Panels): void {
        this.snapping = snap;
        press(this.snapButton, snap);
        press(this.gridButton, grid);
    }

    /** Shows the toggle of the tab order as it is. */
    pressTabOrder(on: boolean): void {
        press(this.tabButton, on);
    }

    showToolbox(classes: readonly ToolboxClass[]): void {
        const take = this.keptTools.draw();
        const group = this.keptGroups.draw();
        keep(this.tools, [...Map.groupBy(classes, tool => tool.group)].map(([name, tools]) => {
            const made = group(name, () => this.page.folds.group("toolbox", name, []));
            // a tool that is the same in all it says stays; another is made again.
            keep(made.querySelector(".content")!, tools.map(tool => take(JSON.stringify(tool), () => this.tool(tool))));
            return made;
        }));
        // a chosen tool stays chosen for as long as it is there.
        if (this.armed && !classes.some(tool => JSON.stringify(tool) === JSON.stringify(this.armed))) {
            this.arm(undefined);
        }
    }

    // a button of the bar: square, its icon alone. Its name is its tooltip, which shows while it is disabled too.
    private button(shape: string, name: string, run: () => void): HTMLButtonElement {
        const button = el("button", { type: "button", "aria-label": name, title: name }, icon(shape));
        button.addEventListener("click", run);
        return button;
    }

    // a tool is dragged onto the form, or chosen and then drawn on it; with the keyboard, or a double-click, its control goes on the form at once.
    private tool(tool: ToolboxClass): HTMLButtonElement {
        // a narrow toolbox shows the icon only, and the name of a tool that has none. The platform's text is only ever an attribute.
        const button = el("button", { type: "button", class: tool.icon ? "tool" : "tool plain", "aria-pressed": "false", "aria-label": tool.label, title: `${tool.label}\n${this.page.strings.toolHint}` },
            icon(tool.icon), el("span", {}, tool.label));
        button.dataset.className = tool.className;
        button.addEventListener("pointerdown", event => {
            if (event.button === 0) {
                this.begin(event, turn => this.toolDrag(turn, tool));
            }
        });
        button.addEventListener("click", event => {
            if (event.detail === 0) {
                this.addAtDefault(tool);
            } else if (event.detail === 1 && !this.dragging) {
                this.arm(this.armed === tool ? undefined : tool);
            }
        });
        button.addEventListener("dblclick", () => {
            this.arm(undefined);
            this.addAtDefault(tool);
        });
        return button;
    }

    private arm(tool: ToolboxClass | undefined): void {
        this.armed = tool;
        for (const button of this.tools.querySelectorAll<HTMLElement>(".tool")) {
            button.setAttribute("aria-pressed", String(button.dataset.className === tool?.className));
        }
        this.page.surface.classList.toggle("drawing", tool !== undefined);
    }

    private get grid(): number {
        return this.snapping ? GridSize : 1;
    }

    private pointOf(event: PointerEvent): Point {
        const { left, top } = this.page.surface.getBoundingClientRect();
        return { x: event.clientX - left, y: event.clientY - top };
    }

    private spotOf(event: PointerEvent): Spot {
        const { left, top, right, bottom } = this.page.canvas.getBoundingClientRect();
        return { ...this.pointOf(event), isOutside: event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom };
    }

    private begin(event: PointerEvent, start: Press["start"]): void {
        this.dragging = false;
        this.press = { from: { x: event.clientX, y: event.clientY }, keys: this.page.selection, start, last: event };
    }

    private pressed(event: PointerEvent): void {
        this.dragging = false;
        this.pressedOn = undefined;
        if (!this.canEdit || event.button !== 0) {
            return;
        }

        const { page, armed } = this;
        page.endLast();
        const at = this.pointOf(event);
        const handle = (event.target as HTMLElement).dataset.handle as Handle | undefined;
        if (armed) {
            this.begin(event, turn => this.drawDrag(turn, armed, at));
        } else if (handle) {
            const held = page.seen(page.selection.at(-1) ?? "");
            page.chosen();
            const meant = page.meant();
            this.begin(event, turn => this.resizeDrag(turn, handle, held, meant()));
        } else if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
            const key = page.keyAt(event.target);
            if (key === undefined) {
                this.begin(event, () => this.selectDrag(at));
            } else {
                const held = page.seen(key)!;
                if (page.selection.includes(key)) {
                    page.chosen();
                } else {
                    page.choose([key], { focus: true });
                }
                this.pressedOn = key;
                const meant = page.meant();
                this.begin(event, turn => (page.canLayOut ? this.dropDrag(turn, at, held, meant()) : this.moveDrag(turn, held, meant())));
            }
        }
    }

    private pointerMoved(event: PointerEvent): void {
        if (!this.press) {
            return;
        }
        if (event.buttons === 0) {
            // the button went up where the page didn't hear it.
            this.cancel();
            return;
        }
        this.follow(this.press, event);
    }

    private follow(press: Press, event: PointerEvent): void {
        press.last = event;
        if (this.drag) {
            this.drag.move(distance(press, event), event);
        } else if (!press.isDrag && isFar(press, event)) {
            press.isDrag = this.dragging = true;
            this.page.whenCurrent(turn => this.startDrag(turn, press));
        }
    }

    // a drag that waited goes on from where the mouse is, or lands where it was let go.
    private startDrag(turn: Turn, press: Press): void {
        if (press.isGivenUp) {
            return;
        }
        this.again = () => turn.again();
        const drag = press.start(turn);
        if (!drag) {
            press.isGivenUp = true;
            this.page.refuse(press.keys);
            return;
        }
        this.page.hold();
        if (press.isUp) {
            this.land(press, drag);
        } else {
            this.drag = drag;
            document.body.setPointerCapture(press.last.pointerId);
            drag.move(distance(press, press.last), press.last);
        }
    }

    private land(press: Press, drag: Drag): void {
        // one that fails ends all the same: the picture it holds is let go.
        this.page.attempt(() => drag.drop(distance(press, press.last), press.last));
        this.finish(drag);
    }

    private released(event: PointerEvent): void {
        const { press, pressedOn, page } = this;
        if (!press) {
            return;
        }

        this.page.attempt(() => this.follow(press, event));
        const { drag } = this;
        this.press = this.drag = this.pressedOn = undefined;
        press.isUp = true;
        if (drag) {
            this.land(press, drag);
        } else if (press.isDrag) {
            // it waits, with the tool it draws: the next press is another's.
            this.arm(undefined);
        } else if (this.armed && page.surface.contains(event.target as Node)) {
            // a click with a tool chosen puts its control there, in its own size.
            this.dragging = true;
            const [tool, at] = [this.armed, this.pointOf(event)];
            this.arm(undefined);
            page.whenCurrent(turn => this.add(turn, tool, at));
        } else if (pressedOn !== undefined) {
            this.dragging = true;
            if (page.selection.length > 1 && page.selection.includes(pressedOn)) {
                page.choose([pressedOn], { focus: true });
            }
        }
    }

    /** Whether the mouse is held on the drawing or the toolbox, or a drop waits for the platform's answer. */
    get isBusy(): boolean {
        return this.press !== undefined || this.drag !== undefined || this.dropping.isHeld;
    }

    /** Says that what the user did waits for the picture. */
    showWait(isWaiting: boolean): void {
        const text = isWaiting ? this.page.strings.waiting : "";
        if (this.waitingText.textContent !== text) {
            this.waitingText.textContent = text;
        }
        this.page.surface.classList.toggle("waiting", isWaiting);
    }

    /** Whether the click that follows a press has nothing left to do: a drag, or the press itself, did its work. */
    tookClick(): boolean {
        const took = this.dragging;
        this.dragging = false;
        return took;
    }

    /** The form's text is another one: a drag goes back until its picture is there, and so does a drop that waits for the platform's answer. */
    textChanged(): void {
        const { drag } = this;
        if (drag || this.dropping.isHeld) {
            this.drag = undefined;
            this.dropping.cancel();
            if (drag) {
                this.finish(drag);
            }
            this.again();
        }
    }

    /** What waits is given up: so is a drag that has yet to begin. */
    gaveUp(): void {
        if (this.press?.isDrag && !this.drag) {
            this.cancel();
        }
    }

    // ends the drag of the mouse's button.
    private cancel(): void {
        const { press, drag } = this;
        this.press = this.drag = undefined;
        if (press) {
            press.isGivenUp = true;
        }
        if (drag) {
            this.dropping.cancel();
            this.finish(drag);
        }
    }

    // that one, and a drop that waits for the platform's answer.
    private cancelAll(): void {
        this.cancel();
        this.dropping.cancel();
    }

    private finish(drag: Drag): void {
        drag.end();
        this.measure.classList.remove("refused");
        this.measure.hidden = true;
        this.page.release();
    }

    private originFor(control: FormControl): Point {
        return originFor(control, (control.parent && this.page.all.get(keyOf(control.parent))) || this.page.form);
    }

    // the controls go where the mouse takes the box it was pressed on, which may have been drawn elsewhere then.
    private moveDrag(turn: Turn, held: FormControl, selected: readonly FormControl[]): Drag | undefined {
        const { page } = this;
        const lead = this.nowOf(held, selected);
        if (!lead) {
            return undefined;
        }
        const controls = movable(selected, page.all);
        const front = controls.includes(lead) ? lead : controls.find(control => ancestorsOf(lead, page.all).includes(control)) ?? controls[0];
        const [x, y] = [held.bounds.left - lead.bounds.left, held.bounds.top - lead.bounds.top];
        const movesBy = (by: Point) => (front ? moved(front, controls, { x: by.x + x, y: by.y + y }, this.originFor(front), this.grid) : []);
        // the boxes carry their part of the picture along.
        const carried = controls.map(control => page.box(keyOf(control.control))).filter(box => box !== undefined);
        return {
            move: by => {
                const moves = movesBy(by);
                page.place(moves);
                for (const [index, box] of carried.entries()) {
                    const { left, top } = controls[index].bounds;
                    box.classList.add("carried");
                    box.style.backgroundImage = `url("${page.image.src}")`;
                    box.style.backgroundSize = `${page.image.offsetWidth}px ${page.image.offsetHeight}px`;
                    box.style.backgroundPosition = `${-left}px ${-top}px`;
                }
                const at = moves.find(move => front && keyOf(move.control) === keyOf(front.control));
                if (at) {
                    const origin = this.originFor(front);
                    this.say(at, placeText(at.left - origin.x, at.top - origin.y));
                }
            },
            drop: by => this.sendMoves(turn, movesBy(by)),
            end: () => {
                page.place([]);
                for (const box of carried) {
                    box.classList.remove("carried");
                    box.style.backgroundImage = "";
                }
            },
        };
    }

    // the control the mouse was pressed on, as the picture has it now: a rename may have given it another name since, and a panel that goes by its
    // number may have another one.
    private nowOf({ control }: FormControl, selected: readonly FormControl[]): FormControl | undefined {
        const key = keyOf(control);
        const isRenamed = !isPanelId(control) && !this.page.all.has(key) && selected.length === 1;
        return isRenamed ? selected[0] : selected.find(one => keyOf(one.control) === key);
    }

    // on a platform that has panels, the controls go into the container they are dragged to. The mouse was pressed on a box where it was drawn then, and
    // holds the same part of it where the picture has it now.
    private dropDrag(turn: Turn, pressed: Point, held: FormControl, selected: readonly FormControl[]): Drag | undefined {
        const { dropping } = this;
        const lead = this.nowOf(held, selected);
        if (!lead) {
            return undefined;
        }
        dropping.take(turn, selected, keyOf(lead.control), heldAt(held.bounds, lead.bounds, pressed));
        return {
            move: (_, event) => dropping.over(this.spotOf(event)),
            drop: (_, event) => {
                dropping.over(this.spotOf(event));
                dropping.letGo();
            },
            end: () => {},
        };
    }

    private resizeDrag(turn: Turn, handle: Handle, held: FormControl | undefined, selected: readonly FormControl[]): Drag | undefined {
        const { page } = this;
        const control = held && this.nowOf(held, selected);
        if (held ? !control || !hasHandle(control, handle) : selected.length > 0) {
            return undefined;
        }
        const bounds: Bounds = control?.bounds ?? page.formBounds;
        // the handle was pressed where it was drawn then.
        const [was, now] = [held?.bounds ?? bounds, bounds].map(box => handleAt(box, handle));
        const moveBy = (by: Point): Move => ({
            control: control?.control ?? null, ...resized(bounds, handle, { x: by.x + was.x - now.x, y: by.y + was.y - now.y }, control ? this.originFor(control) : { x: bounds.left, y: bounds.top }, this.grid),
        });
        return {
            move: by => {
                const move = moveBy(by);
                page.place([move]);
                this.say(move, `${round(move.width)} × ${round(move.height)}`);
            },
            drop: by => this.sendMoves(turn, [moveBy(by)]),
            end: () => page.place([]),
        };
    }

    // a rectangle drawn on the form selects the controls it touches: those that aren't inside another. One drawn from the empty place of a panel, which
    // is the form's too, selects those in the panel.
    private selectDrag(from: Point): Drag {
        const inside = keyOf(containerAt(this.page.controls, from)?.control ?? null);
        const box = (by: Point) => boxBetween(from, { x: from.x + by.x, y: from.y + by.y });
        return {
            move: by => this.showRubber(box(by)),
            drop: by => this.page.choose(touched(this.page.controls, box(by)).filter(control => keyOf(control.parent) === inside).map(control => keyOf(control.control)), { focus: true }),
            end: () => (this.rubber.hidden = true),
        };
    }

    private drawDrag(turn: Turn, tool: ToolboxClass, from: Point): Drag {
        const box = (by: Point) => boxBetween(this.onGrid(from), this.onGrid({ x: from.x + by.x, y: from.y + by.y }, from));
        return {
            move: by => {
                this.showRubber(box(by));
                this.say(box(by), `${round(box(by).width)} × ${round(box(by).height)}`);
            },
            drop: by => {
                const { left, top, width, height } = box(by);
                if (width === 0 && height === 0) {
                    this.add(turn, tool, from);
                    return;
                }
                // a rectangle is where the user wants the control: over a panel, not in it. One without an area has the size of the class.
                const size = width > 0 && height > 0 ? { width, height } : undefined;
                this.arm(undefined);
                this.sendAdd(turn, tool, drawnIn(this.page.controls, this.page.all, from), { x: left, y: top }, size);
            },
            end: () => (this.rubber.hidden = true),
        };
    }

    private toolDrag(turn: Turn, tool: ToolboxClass): Drag {
        const { dropping, page } = this;
        let isBrought = false;
        const over = (event: PointerEvent) => {
            const spot = this.spotOf(event);
            if (!isBrought) {
                isBrought = true;
                dropping.bring(turn, tool, spot);
            }
            dropping.over(spot);
        };
        return {
            move: (_, event) => {
                this.arm(undefined);
                if (page.canLayOut) {
                    over(event);
                }
                this.ghost.hidden = false;
                this.ghost.textContent = tool.label;
                setBox(this.ghost, { left: event.clientX, top: event.clientY, width: tool.width, height: tool.height });
                this.ghost.classList.toggle("refused", !this.isOnForm(event));
            },
            drop: (_, event) => {
                if (page.canLayOut) {
                    over(event);
                    dropping.letGo();
                } else if (this.isOnForm(event)) {
                    this.add(turn, tool, this.pointOf(event));
                }
            },
            end: () => (this.ghost.hidden = true),
        };
    }

    private isOnForm(event: PointerEvent): boolean {
        const canvas = this.page.canvas.getBoundingClientRect();
        return has(this.page.formBounds, this.pointOf(event))
            && event.clientX >= canvas.left && event.clientX < canvas.right && event.clientY >= canvas.top && event.clientY < canvas.bottom;
    }

    // a point on the grid of what a control drawn there is put in; the end of a rectangle is on the grid of what it began in.
    private onGrid(point: Point, start = point): Point {
        const origin = originOf(drawnIn(this.page.controls, this.page.all, start) ?? this.page.form);
        return { x: snap(point.x, origin.x, this.grid), y: snap(point.y, origin.y, this.grid) };
    }

    // a click with a tool: its control goes there as if the tool had been dragged there.
    private add(turn: Turn, tool: ToolboxClass, point: Point): void {
        this.again = () => turn.again(next => this.add(next, tool, point));
        if (this.page.canLayOut) {
            this.dropping.bring(turn, tool, point);
            this.dropping.over({ ...point, isOutside: false });
            this.dropping.letGo();
        } else {
            this.sendAdd(turn, tool, containerAt(this.page.controls, point), this.onGrid(point));
        }
    }

    private sendAdd(turn: Turn, tool: ToolboxClass, container: FormControl | undefined, at: Point, size?: { width: number; height: number }): void {
        turn.edit({
            kind: "add", className: tool.className, container: container?.control ?? null, page: container?.selectedPage ?? null,
            left: at.x, top: at.y, width: size?.width ?? null, height: size?.height ?? null,
        });
    }

    // in the selected container, or the one the selected control is in, or on the form: near its corner.
    private addAtDefault(tool: ToolboxClass): void {
        const meant = this.page.meant();
        this.page.whenCurrent(turn => {
            const last = meant().at(-1);
            const container = last && last.isShown ? [last, ...ancestorsOf(last, this.page.all)].find(control => control.isContainer) : undefined;
            const origin = originOf(container ?? this.page.form);
            this.sendAdd(turn, tool, container, { x: origin.x + GridSize, y: origin.y + GridSize });
        });
    }

    private sendMoves(turn: Turn, moves: readonly Move[]): void {
        const changed = moves.filter(move => {
            const now: Bounds = this.page.all.get(keyOf(move.control))?.bounds ?? this.page.formBounds;
            return move.left !== now.left || move.top !== now.top || move.width !== now.width || move.height !== now.height;
        });
        if (changed.length > 0) {
            turn.edit({ kind: "place", moves: changed });
        }
    }

    // does something to the selected controls, once the picture has them as the text does; it says so when none of them is there any more.
    private toSelected(act: (turn: Turn, controls: readonly FormControl[]) => void, more?: Pick<Waiting, "moves" | "isOpen">): Waiting {
        const { page } = this;
        const meant = page.meant();
        const { selection } = page;
        return page.whenCurrent(turn => {
            const controls = meant();
            if (controls.length > 0) {
                act(turn, controls);
            } else if (selection.length > 0) {
                page.refuse(selection);
            }
        }, more);
    }

    private delete(): void {
        this.toSelected((turn, controls) => turn.edit({ kind: "delete", controls: controls.map(({ control }) => control) }));
    }

    private openHandler(): void {
        const control = this.page.selected().at(-1)?.control ?? null;
        this.page.inTurn(turn => turn.openHandler(control, null));
    }

    private key(event: KeyboardEvent): void {
        if (this.page.canLayOut && event.key === "ArrowUp" && event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey) {
            this.selectHolder();
            event.preventDefault();
            event.stopPropagation();
            return;
        }
        if (!this.canEdit || event.altKey || event.metaKey) {
            return;
        }

        const side = SideOf[event.key];
        if (side) {
            this.tap(side, event);
        } else {
            this.page.endLast();
            if (event.key === "Delete" && !event.ctrlKey && !event.shiftKey) {
                this.delete();
            } else if (event.key === "Enter" && !event.ctrlKey && this.canCode) {
                this.openHandler();
            } else if (event.key === "F2" && !event.ctrlKey && this.canCode) {
                this.page.askName();
            } else if (event.key === "Tab" && !event.ctrlKey) {
                this.page.walk(event.shiftKey ? -1 : 1);
            } else if (event.key === "Escape") {
                this.page.leave();
            } else {
                return;
            }
        }
        event.preventDefault();
        event.stopPropagation();
    }

    /** Selects what holds the selection: its container, or the form. */
    private selectHolder(): void {
        const holder = this.page.selected().at(-1)?.parent;
        this.page.choose(holder ? [keyOf(holder)] : [], { focus: true });
    }

    // an arrow key moves the selection to the next line of the grid, or its right or bottom side with Shift, and by one with Ctrl. The boxes move at once.
    // The text has the steps once the key is up and the picture is there: all those since then are one change, and one step to undo.
    private tap(side: Side, { shiftKey: isResize, ctrlKey, repeat }: KeyboardEvent): void {
        const { page, steps } = this;
        // in a container that places its controls, the next place that way is the platform's to say: a key held down goes on once the picture shows its
        // last step, or its steps would go on after it is let go.
        const isArranged = !isResize && (page.selected().at(-1)?.isPlaced || (!page.isCurrent && this.dropping.isArranging));
        if (isArranged && repeat && !page.isCurrent) {
            return;
        }

        const tap = { ...WayOf[side], side, grid: ctrlKey ? 1 : this.grid };
        if (steps && steps.isResize === isResize && page.canJoin(steps.waiting)) {
            steps.taps.push(tap);
            steps.waiting.isOpen = !isArranged;
            page.redraw();
            return;
        }

        const taps = [tap];
        const meant = page.meant();
        const waiting = this.toSelected((turn, controls) => {
            if (controls.at(-1)!.isPlaced && !isResize) {
                this.stepTo(turn, controls, taps);
            } else {
                this.sendMoves(turn, stepped(controls, taps, isResize, page.form, page.all));
            }
            page.redraw();
        }, isArranged ? undefined : { isOpen: true, moves: all => stepped(meant(all), taps, isResize, page.form, all) });
        this.steps = { isResize, taps, waiting };
    }

    // each step is the platform's next place that way from the one before. A panel without a name has another number after a step, which the picture tells.
    private stepTo(turn: Turn, selected: readonly FormControl[], taps: Steps["taps"]): void {
        const { page } = this;
        const controls = takeable(selected, page.controls, page.all).map(({ control }) => control);
        if (controls.length === 0) {
            return;
        }
        for (const { side } of taps.splice(0, controls.some(isPanelId) ? 1 : taps.length)) {
            turn.edit({ kind: "step", controls, direction: side });
        }
        if (taps.length > 0) {
            turn.again();
        }
    }

    private showRubber(box: Bounds): void {
        this.rubber.hidden = false;
        setBox(this.rubber, box);
    }

    private say(at: Bounds, text: string): void {
        this.measure.hidden = false;
        this.measure.textContent = text;
        // a long text, such as a reason, doesn't go out of the part of the form that shows.
        const { canvas, surface } = this.page;
        const room = canvas.scrollLeft + canvas.clientWidth - surface.offsetLeft - this.measure.offsetWidth - 4;
        this.measure.style.left = `${Math.max(0, Math.min(at.left, room))}px`;
        this.measure.style.top = `${at.top + at.height + 4}px`;
    }

    /** The handles around the last chosen control, or on the sides of the form that can move. */
    drawHandles(at?: Bounds): void {
        const control = this.page.selected().at(-1);
        const isForm = this.page.selection.length === 0;
        this.handles.hidden = !this.canEdit || !(isForm ? this.page.form?.canResize ?? true : control?.isShown && control.canResize);
        this.handles.classList.toggle("form", isForm);
        const box = at ?? (control && (this.page.seen(keyOf(control.control)) ?? control).bounds) ?? this.page.formBounds;
        setBox(this.handles, box);
        for (const handle of this.handles.querySelectorAll<HTMLElement>(".handle")) {
            handle.hidden = control !== undefined && !offers(control, handle.dataset.handle as Handle);
        }
        // the middle handles of a thin control would cover it.
        this.handles.classList.toggle("flat", box.height < MiddleHandles);
        this.handles.classList.toggle("narrow", box.width < MiddleHandles);
        setAttributes(this.deleteButton, { disabled: isForm });
    }
}

// the side each arrow key points to.
const SideOf: Readonly<Record<string, Side>> = { ArrowLeft: "left", ArrowUp: "top", ArrowRight: "right", ArrowDown: "bottom" };

// the way each side is.
const WayOf: Readonly<Record<Side, Point>> = { left: { x: -1, y: 0 }, top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 } };

// the handle in the middle of each side.
const HandleOf: Readonly<Record<Side, Handle>> = { left: "w", top: "n", right: "e", bottom: "s" };

// a control that says which sides can move has their handles only.
function offers({ handles }: FormControl, handle: Handle): boolean {
    return !handles?.length || handles.some(side => HandleOf[side] === handle);
}

function hasHandle(control: FormControl, handle: Handle): boolean {
    return control.isShown && control.canResize && offers(control, handle);
}

// where the sides a handle moves are.
function handleAt({ left, top, width, height }: Bounds, handle: Handle): Point {
    return { x: handle.includes("w") ? left : left + width, y: handle.includes("n") ? top : top + height };
}

function distance({ from }: Press, { clientX, clientY }: PointerEvent): Point {
    return { x: clientX - from.x, y: clientY - from.y };
}

function isFar(press: Press, event: PointerEvent): boolean {
    const { x, y } = distance(press, event);
    return Math.abs(x) >= DragDistance || Math.abs(y) >= DragDistance;
}

function pressed(toggle: HTMLButtonElement): boolean {
    return toggle.getAttribute("aria-pressed") === "true";
}

function press(toggle: HTMLButtonElement, on: boolean): void {
    toggle.setAttribute("aria-pressed", String(on));
}

/** What is said of a place while a control is dragged there. */
export function placeText(left: number, top: number): string {
    return `${round(left)}, ${round(top)}`;
}

function round(value: number): number {
    return Math.round(value * 100) / 100;
}

export function setBox(element: HTMLElement, { left, top, width, height }: Bounds): void {
    const { style } = element;
    style.left = `${left}px`;
    style.top = `${top}px`;
    style.width = `${width}px`;
    style.height = `${height}px`;
}
