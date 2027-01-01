// Editing on the page: moves and sizes by mouse and keys, the toolbox, delete. The page moves boxes by itself while the user drags; the platform is
// asked once, when they let go, and decides what the text becomes.
import { type Bounds, type ControlId, type EditAction, type FormControl, type Move, type Panels, type Side, type ToolboxClass, isPanelId, keyOf } from "../designer";
import { BarIcons } from "./barIcons";
import { el, icon, setAttributes } from "./dom";
import { takeable } from "./drops";
import { type Spot, Dropping } from "./dropping";
import { Kept, keep } from "./keep";
import { type Handle, type Point, GridSize, Handles, ancestorsOf, boxBetween, containerAt, drawnIn, has, heldAt, movable, moved, originFor, originOf, resized, snap, step, touched } from "./layout";
import type { Page } from "./main";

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
    /** Whether it goes by places that are good for one text only: another text ends it. */
    readonly isForOneText?: boolean;
}

/** The mouse is down, from a point: once it is a drag, that starts, and only then does it read where the controls are. */
interface Press {
    readonly from: Point;
    /** Nothing, when what the mouse was pressed on is gone. */
    start(): Drag | undefined;
}

export class Editing {
    private canEdit = false;
    private canCode = false;
    private snapping = true;
    private armed: ToolboxClass | undefined;
    private press: Press | undefined;
    private drag: Drag | undefined;
    private dragging = false;
    // the control the mouse was pressed on: its handles may be under the mouse by the time the click ends.
    private pressedOn: string | undefined;
    // the moves the arrow keys made since the last one the platform was asked for.
    private stepped: readonly Move[] | undefined;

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
    // the user tried to drag on a picture that is out of date; it is said then, and not at each drop, where it would only flash.
    private hasToWait = false;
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
        surface.addEventListener("keyup", () => this.sendSteps());
        surface.addEventListener("focusout", () => this.sendSteps());
        // a press with a drag under way: its release never came here, as when VS Code lost the mouse meanwhile.
        window.addEventListener("pointerdown", () => this.press && this.cancel(), { capture: true });
        window.addEventListener("pointermove", event => this.pointerMoved(event));
        window.addEventListener("pointerup", event => this.released(event));
        window.addEventListener("pointercancel", () => this.cancel());
        window.addEventListener("keydown", event => {
            // an open dialog takes Escape itself.
            if (event.key === "Escape" && (this.press || this.armed || this.dropping.isHeld) && !(event.target as HTMLElement).closest?.("dialog")) {
                event.preventDefault();
                event.stopPropagation();
                this.cancel();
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
            this.cancel();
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
                this.begin(event, () => this.toolDrag(tool));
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
        this.press = { from: { x: event.clientX, y: event.clientY }, start };
    }

    private pressed(event: PointerEvent): void {
        this.dragging = false;
        this.pressedOn = undefined;
        if (!this.canEdit || event.button !== 0) {
            return;
        }

        if (this.dropping.isHeld) {
            // the last drop has the platform's answer to wait for, and this press does nothing: not even its click.
            this.dragging = true;
            this.showWait(true);
            return;
        }
        this.sendSteps();
        const { page, armed } = this;
        const at = this.pointOf(event);
        const handle = (event.target as HTMLElement).dataset.handle as Handle | undefined;
        if (armed) {
            this.begin(event, () => this.drawDrag(armed, at));
        } else if (handle) {
            const held = page.seen(page.selection.at(-1) ?? "");
            this.begin(event, () => this.resizeDrag(handle, held));
        } else if (!event.ctrlKey && !event.metaKey && !event.shiftKey) {
            const key = page.keyAt(event.target);
            if (key === undefined) {
                this.begin(event, () => this.selectDrag(at));
            } else {
                const held = page.seen(key)!;
                if (!page.selection.includes(key)) {
                    page.choose([key], { focus: true });
                }
                this.pressedOn = key;
                if (page.canLayOut) {
                    this.begin(event, () => this.dropDrag(at, held));
                } else {
                    const drag = this.moveDrag(page.all.get(key)!);
                    this.begin(event, () => drag);
                }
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
        if (!this.drag) {
            if (!isFar(press, event) || this.hasToCatchUp()) {
                return;
            }
            this.dragging = true;
            this.drag = press.start();
            if (!this.drag) {
                this.press = undefined;
                return;
            }
            this.page.hold();
            document.body.setPointerCapture(event.pointerId);
        }
        this.drag.move(distance(press, event), event);
    }

    private released(event: PointerEvent): void {
        const { press, pressedOn, page } = this;
        if (!press) {
            return;
        }

        if (!this.drag) {
            // the picture a drag waited for may have come since the mouse last moved.
            this.follow(press, event);
        }
        const { drag } = this;
        this.press = this.drag = this.pressedOn = undefined;
        if (drag) {
            drag.drop(distance(press, event), event);
            this.finish(drag);
        } else if (isFar(press, event)) {
            // a drag that couldn't begin isn't a click either.
            this.dragging = true;
        } else if (this.armed && page.surface.contains(event.target as Node)) {
            // a click with a tool chosen puts its control there, in its own size.
            this.dragging = true;
            if (!this.hasToCatchUp()) {
                this.add(this.armed, this.pointOf(event));
            }
        } else if (pressedOn !== undefined) {
            this.dragging = true;
            if (page.selection.length > 1 && page.selection.includes(pressedOn)) {
                page.choose([pressedOn], { focus: true });
            }
        }
    }

    // the last action is about to move what the mouse is on: nothing goes by where the controls are until the picture shows it.
    private hasToCatchUp(): boolean {
        const { canLayOut, isBehind } = this.page;
        if (canLayOut && isBehind) {
            this.showWait(true);
        }
        return canLayOut && isBehind;
    }

    /** Says that a drag has to wait, once one was tried, for as long as the last drop is on its way. */
    showWait(wasTried = this.hasToWait): void {
        this.hasToWait = wasTried && (this.page.isBehind || this.dropping.isHeld);
        const text = this.hasToWait ? this.page.strings.waiting : "";
        if (this.waitingText.textContent !== text) {
            this.waitingText.textContent = text;
        }
        this.page.surface.classList.toggle("waiting", this.hasToWait);
    }

    /** Whether the click that follows a press has nothing left to do: a drag, or the press itself, did its work. */
    tookClick(): boolean {
        const took = this.dragging;
        this.dragging = false;
        return took;
    }

    /** The form's text is another one. A drag that has only been pressed begins on the picture of that text. */
    textChanged(): void {
        if (this.drag?.isForOneText || this.dropping.isHeld) {
            this.cancel();
        }
    }

    private cancel(): void {
        const { drag } = this;
        this.press = this.drag = undefined;
        this.dropping.cancel();
        if (drag) {
            this.finish(drag);
        }
    }

    private finish(drag: Drag): void {
        drag.end();
        this.measure.classList.remove("refused");
        this.measure.hidden = true;
        this.page.release();
    }

    private send(action: EditAction): void {
        this.page.edit(action);
    }

    private originFor(control: FormControl): Point {
        return originFor(control, (control.parent && this.page.all.get(keyOf(control.parent))) || this.page.form);
    }

    private moveDrag(lead: FormControl): Drag {
        const { page } = this;
        const controls = movable(page.selected(), page.all);
        const front = controls.includes(lead) ? lead : controls.find(control => ancestorsOf(lead, page.all).includes(control)) ?? controls[0];
        const movesBy = (by: Point) => (front ? moved(front, controls, by, this.originFor(front), this.grid) : []);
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
            drop: by => this.sendMoves(movesBy(by)),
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
    private nowOf({ control }: FormControl): FormControl | undefined {
        const { selection, all } = this.page;
        const key = keyOf(control);
        const isRenamed = !isPanelId(control) && !all.has(key) && selection.length === 1;
        return selection.includes(key) ? all.get(key) : isRenamed ? all.get(selection[0]) : undefined;
    }

    // on a platform that has panels, the controls go into the container they are dragged to. The mouse was pressed on a box where it was drawn then, and
    // holds the same part of it where the picture has it now.
    private dropDrag(pressed: Point, held: FormControl): Drag | undefined {
        const { dropping } = this;
        const lead = this.nowOf(held);
        if (!lead) {
            return undefined;
        }
        dropping.take(keyOf(lead.control), heldAt(held.bounds, lead.bounds, pressed));
        return {
            isForOneText: true,
            move: (_, event) => dropping.over(this.spotOf(event)),
            drop: (_, event) => {
                dropping.over(this.spotOf(event));
                dropping.letGo();
            },
            end: () => {},
        };
    }

    private resizeDrag(handle: Handle, held: FormControl | undefined): Drag | undefined {
        const { page } = this;
        const control = held && this.nowOf(held);
        if (held ? !control || !hasHandle(control, handle) : page.selection.length > 0) {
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
            drop: by => this.sendMoves([moveBy(by)]),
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

    private drawDrag(tool: ToolboxClass, from: Point): Drag {
        const box = (by: Point) => boxBetween(this.onGrid(from), this.onGrid({ x: from.x + by.x, y: from.y + by.y }, from));
        return {
            move: by => {
                this.showRubber(box(by));
                this.say(box(by), `${round(box(by).width)} × ${round(box(by).height)}`);
            },
            drop: by => {
                const { left, top, width, height } = box(by);
                if (width === 0 && height === 0) {
                    this.add(tool, from);
                    return;
                }
                // a rectangle is where the user wants the control: over a panel, not in it. One without an area has the size of the class.
                const size = width > 0 && height > 0 ? { width, height } : undefined;
                this.arm(undefined);
                this.sendAdd(tool, drawnIn(this.page.controls, this.page.all, from), { x: left, y: top }, size);
            },
            end: () => (this.rubber.hidden = true),
        };
    }

    private toolDrag(tool: ToolboxClass): Drag {
        const { dropping, page } = this;
        let isBrought = false;
        const over = (event: PointerEvent) => {
            const spot = this.spotOf(event);
            if (!isBrought) {
                isBrought = true;
                dropping.bring(tool, spot);
            }
            dropping.over(spot);
        };
        return {
            isForOneText: page.canLayOut,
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
                    this.add(tool, this.pointOf(event));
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
    private add(tool: ToolboxClass, point: Point): void {
        this.arm(undefined);
        if (this.page.canLayOut) {
            this.dropping.bring(tool, point);
            this.dropping.over({ ...point, isOutside: false });
            this.dropping.letGo();
        } else {
            this.sendAdd(tool, containerAt(this.page.controls, point), this.onGrid(point));
        }
    }

    private sendAdd(tool: ToolboxClass, container: FormControl | undefined, at: Point, size?: { width: number; height: number }): void {
        this.send({
            kind: "add", className: tool.className, container: container?.control ?? null, page: container?.selectedPage ?? null,
            left: at.x, top: at.y, width: size?.width ?? null, height: size?.height ?? null,
        });
    }

    // in the selected container, or the one the selected control is in, or on the form: near its corner.
    private addAtDefault(tool: ToolboxClass): void {
        // what was just dropped is the selected control, and its container is about to be another one.
        if (this.dropping.isSettling && this.hasToCatchUp()) {
            return;
        }
        const last = this.page.selected().at(-1);
        const container = last && last.isShown ? [last, ...ancestorsOf(last, this.page.all)].find(control => control.isContainer) : undefined;
        const origin = originOf(container ?? this.page.form);
        this.send({
            kind: "add", className: tool.className, container: container?.control ?? null, page: container?.selectedPage ?? null,
            left: origin.x + GridSize, top: origin.y + GridSize, width: null, height: null,
        });
    }

    private sendMoves(moves: readonly Move[]): void {
        const changed = moves.filter(move => {
            const now: Bounds = this.page.all.get(keyOf(move.control))?.bounds ?? this.page.formBounds;
            return move.left !== now.left || move.top !== now.top || move.width !== now.width || move.height !== now.height;
        });
        if (changed.length > 0) {
            this.send({ kind: "place", moves: changed });
        }
    }

    private delete(): void {
        const controls: ControlId[] = this.page.idsOf(this.page.selection);
        if (controls.length > 0) {
            this.send({ kind: "delete", controls });
        }
    }

    private openHandler(): void {
        this.page.post({ type: "handler", control: this.page.selected().at(-1)?.control ?? null, event: null });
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

        const arrows: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };
        const arrow = arrows[event.key];
        const last = this.page.selected().at(-1);
        const isStep = last?.isPlaced && !event.shiftKey;
        if (arrow && last && this.page.isRearranging && (!isStep || this.dropping.isSettling) && this.hasToCatchUp()) {
            // where the control is, and whether its container places it, is about to change.
        } else if (arrow && isStep) {
            this.sendSteps();
            this.stepTo(SideOf[event.key], event.repeat);
        } else if (arrow) {
            this.stepBy(arrow, event.shiftKey, event.ctrlKey ? 1 : this.grid);
        } else {
            this.sendSteps();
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

    // in a container that places its controls, an arrow key asks the platform for the next place that way. A key held down goes on once it is there.
    private stepTo(direction: Side, isRepeated: boolean): void {
        const { page } = this;
        const controls = takeable(page.selected(), page.controls, page.all).map(({ control }) => control);
        if (controls.length > 0 && !(page.isRearranging && (isRepeated || controls.some(isPanelId)))) {
            this.send({ kind: "step", controls, direction });
        }
    }

    // an arrow key moves the selection to the next line of the grid, or its right or bottom side with Shift, and by one with Ctrl. A key held down
    // moves the boxes, and the text once it is let go: one step to undo.
    private stepBy({ x, y }: Point, resize: boolean, grid: number): void {
        const { page } = this;
        const selected = page.selected();
        const lead = selected.at(-1);
        if (!lead || !(resize ? lead.canResize : lead.canMove)) {
            return;
        }

        if (!this.stepped) {
            page.hold();
        }
        const before = new Map(this.stepped?.map(move => [keyOf(move.control), move]));
        const now = (control: FormControl): Bounds => before.get(keyOf(control.control)) ?? control.bounds;
        const { left, top, width, height } = now(lead);
        const origin = this.originFor(lead);
        if (resize) {
            this.stepped = [{
                control: lead.control, left, top,
                width: x ? Math.max(1, step(left + width, origin.x, grid, x) - left) : width,
                height: y ? Math.max(1, step(top + height, origin.y, grid, y) - top) : height,
            }];
        } else {
            const controls = movable(selected, page.all);
            const dx = x ? step(left, origin.x, grid, x) - left : 0;
            const dy = y ? step(top, origin.y, grid, y) - top : 0;
            this.stepped = controls.map(control => ({ control: control.control, ...now(control), left: now(control).left + dx, top: now(control).top + dy }));
        }
        page.place(this.stepped);
    }

    private sendSteps(): void {
        const moves = this.stepped;
        if (moves) {
            this.stepped = undefined;
            this.sendMoves(moves);
            this.page.place([]);
            this.page.release();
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
        const box = at ?? control?.bounds ?? this.page.formBounds;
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
