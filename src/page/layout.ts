// Where things go on the designer's page: the grid, a move or a resize under the mouse, what is under a point. No page API here, so the tests run it.
import { type Bounds, type FormControl, type Move, keyOf } from "../designer";

export interface Point {
    readonly x: number;
    readonly y: number;
}

/** A side or a corner of a control's box, by its compass letters. */
export type Handle = "n" | "ne" | "e" | "se" | "s" | "sw" | "w" | "nw";

export const Handles: readonly Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

/** The distance between two lines of the grid. */
export const GridSize = 8;

/** The nearest line of a grid that starts at an origin. */
export function snap(value: number, origin: number, grid: number): number {
    return grid <= 1 ? Math.round(value) : origin + Math.round((value - origin) / grid) * grid;
}

/** The next line of the grid from a value, in a direction (-1 or 1): where an arrow key takes an edge. */
export function step(value: number, origin: number, grid: number, direction: number): number {
    if (grid <= 1) {
        return value + direction;
    }
    const lines = (value - origin) / grid;
    return origin + (direction > 0 ? Math.floor(lines) + 1 : Math.ceil(lines) - 1) * grid;
}

/** Where the children of a container, or of the form, count from, in the picture. */
export function originOf(container: Pick<FormControl, "bounds" | "inside"> | undefined): Point {
    return container ? { x: container.inside?.left ?? container.bounds.left, y: container.inside?.top ?? container.bounds.top } : { x: 0, y: 0 };
}

/** Where a control counts from in what directly holds it: the corner of its cell, where there are cells. */
export function originFor(control: Pick<FormControl, "cell">, container: Pick<FormControl, "bounds" | "inside" | "cells"> | undefined): Point {
    const cell = typeof control.cell === "number" ? container?.cells?.[control.cell] : undefined;
    return cell ? { x: cell.left, y: cell.top } : originOf(container);
}

/** Where a control dropped at a point of a container counts from. */
export function originAt(container: Pick<FormControl, "bounds" | "inside" | "cells"> | undefined, point: Point): Point {
    const cell = container?.cells?.find(cell => has(cell, point));
    return cell ? { x: cell.left, y: cell.top } : originOf(container);
}

/** The dots of the form or of a container: from the origin its controls snap from, in its client area, and not over the holes. */
export interface GridArea {
    readonly origin: Point;
    readonly area: Bounds;
    readonly holes: readonly Bounds[];
}

/**
 * The areas that have dots: the form, whose bounds are its client area, then each container that shows, in its client area. Where the platform gives
 * none, the container's right and bottom borders are
 * taken to be as thick as the thinner of its left and top ones, the side of a caption or of tabs. A control with pages whose left and top borders are
 * alike may have its tabs under or beside the pages, and has no dots. A container with cells has the dots of each cell, from the cell's corner, and one
 * that places its controls has none.
 */
export function gridAreas(form: Pick<FormControl, "bounds" | "inside" | "client" | "cells">, controls: readonly FormControl[]): GridArea[] {
    const all = byKey(controls);
    const shown = controls.filter(control => control.isShown);
    const borderOf = (container: Pick<FormControl, "bounds" | "inside">) => Math.min(originOf(container).x - container.bounds.left, originOf(container).y - container.bounds.top);
    const areasOf = (container: Pick<FormControl, "bounds" | "inside" | "client" | "cells">, border: number, over: readonly FormControl[]): GridArea[] => {
        const origin = originOf(container);
        const { left, top, width, height } = container.bounds;
        const area = container.client ?? { left: origin.x, top: origin.y, width: left + width - border - origin.x, height: top + height - border - origin.y };
        const holes = over.map(control => control.bounds);
        return container.cells?.length
            ? container.cells.map(cell => ({ origin: { x: cell.left, y: cell.top }, area: common(cell, area), holes }))
            : [{ origin, area, holes }];
    };
    const containers = shown.filter(control => control.isContainer && !control.placesControls
        && !(!control.client && control.pages.length > 0 && originOf(control).x - control.bounds.left === originOf(control).y - control.bounds.top));
    return [...areasOf(form, 0, shown), ...containers.flatMap(container => {
        // what is in it, and what is drawn over it: not the containers it is in.
        const outer = ancestorsOf(container, all);
        return areasOf(container, borderOf(container), shown.filter((other, index) => other !== container && !outer.includes(other)
            && (index > shown.indexOf(container) || ancestorsOf(other, all).includes(container))));
    })].filter(({ area }) => area.width > 0 && area.height > 0);
}

export function byKey(controls: readonly FormControl[]): Map<string, FormControl> {
    return new Map(controls.map(control => [keyOf(control.control), control]));
}

/** The containers a control is in, the nearest first. */
export function ancestorsOf(control: FormControl, all: ReadonlyMap<string, FormControl>): FormControl[] {
    const found: FormControl[] = [];
    for (let parent = control.parent; parent; ) {
        const container = all.get(keyOf(parent));
        if (!container || found.includes(container)) {
            break;
        }
        found.push(container);
        parent = container.parent;
    }
    return found;
}

/** The selected controls a drag moves: those that can move, without the ones that go along inside a container that moves too. */
export function movable(selected: readonly FormControl[], all: ReadonlyMap<string, FormControl>): FormControl[] {
    const moving = selected.filter(control => control.canMove);
    return moving.filter(control => !ancestorsOf(control, all).some(container => moving.includes(container)));
}

/** The moves of controls dragged by a distance: the grid places the one under the mouse, and the others keep their distance from it. */
export function moved(lead: FormControl, others: readonly FormControl[], by: Point, origin: Point, grid: number): Move[] {
    const dx = snap(lead.bounds.left + by.x, origin.x, grid) - lead.bounds.left;
    const dy = snap(lead.bounds.top + by.y, origin.y, grid) - lead.bounds.top;
    return others.map(({ control, bounds }) => ({ control, ...bounds, left: bounds.left + dx, top: bounds.top + dy }));
}

/** A tap of an arrow key: its direction, and the grid it goes along. */
export interface Tap extends Point {
    readonly grid: number;
}

/**
 * Where taps of the arrow keys take the selected controls, one after the other: the last chosen control to the next line of the grid, and the others
 * along with it; or its right and bottom sides, when they resize it.
 */
export function stepped(selected: readonly FormControl[], taps: readonly Tap[], isResize: boolean, form: Pick<FormControl, "bounds"> | undefined,
    all: ReadonlyMap<string, FormControl>): Move[] {
    const lead = selected.at(-1);
    if (!lead || !(isResize ? lead.canResize : lead.canMove)) {
        return [];
    }
    const origin = originFor(lead, (lead.parent && all.get(keyOf(lead.parent))) || form);
    let { left, top, width, height } = lead.bounds;
    for (const { x, y, grid } of taps) {
        if (isResize) {
            width = x ? Math.max(1, step(left + width, origin.x, grid, x) - left) : width;
            height = y ? Math.max(1, step(top + height, origin.y, grid, y) - top) : height;
        } else {
            left = x ? step(left, origin.x, grid, x) : left;
            top = y ? step(top, origin.y, grid, y) : top;
        }
    }
    if (isResize) {
        return [{ control: lead.control, left, top, width, height }];
    }
    const [dx, dy] = [left - lead.bounds.left, top - lead.bounds.top];
    return movable(selected, all).map(({ control, bounds }) => ({ control, ...bounds, left: bounds.left + dx, top: bounds.top + dy }));
}

/** The controls once some have moved, with what is inside a container that moved. */
export function withMoves(controls: readonly FormControl[], moves: readonly Move[]): readonly FormControl[] {
    if (moves.length === 0) {
        return controls;
    }

    const all = byKey(controls);
    const byControl = new Map(moves.map(move => [keyOf(move.control), move]));
    return controls.map(control => {
        const move = byControl.get(keyOf(control.control));
        if (move) {
            const { left, top, width, height } = move;
            const inside = control.inside && { left: control.inside.left + left - control.bounds.left, top: control.inside.top + top - control.bounds.top };
            return { ...control, bounds: { left, top, width, height }, inside };
        }

        const container = ancestorsOf(control, all).find(other => byControl.has(keyOf(other.control)));
        if (!container) {
            return control;
        }
        const to = byControl.get(keyOf(container.control))!;
        const [dx, dy] = [to.left - container.bounds.left, to.top - container.bounds.top];
        const { bounds, inside } = control;
        return {
            ...control,
            bounds: { ...bounds, left: bounds.left + dx, top: bounds.top + dy },
            inside: inside && { left: inside.left + dx, top: inside.top + dy },
        };
    });
}

/** The point that holds a box by the same part of it as another point held it where it was drawn. */
export function heldAt(drawn: Bounds, now: Bounds, point: Point): Point {
    return {
        x: now.left + (point.x - drawn.left) * (drawn.width > 0 ? now.width / drawn.width : 1),
        y: now.top + (point.y - drawn.top) * (drawn.height > 0 ? now.height / drawn.height : 1),
    };
}

/** The box a handle dragged by a distance leaves: the sides the handle holds follow the mouse, on the grid, and the others stay. */
export function resized(bounds: Bounds, handle: Handle, by: Point, origin: Point, grid: number): Bounds {
    let { left, top } = bounds;
    let right = left + bounds.width;
    let bottom = top + bounds.height;
    if (handle.includes("w")) {
        left = Math.min(snap(left + by.x, origin.x, grid), right - 1);
    }
    if (handle.includes("e")) {
        right = Math.max(snap(right + by.x, origin.x, grid), left + 1);
    }
    if (handle.includes("n")) {
        top = Math.min(snap(top + by.y, origin.y, grid), bottom - 1);
    }
    if (handle.includes("s")) {
        bottom = Math.max(snap(bottom + by.y, origin.y, grid), top + 1);
    }
    // a side that didn't move keeps the control's own size, whatever its decimals.
    return {
        left, top,
        width: handle.includes("w") || handle.includes("e") ? right - left : bounds.width,
        height: handle.includes("n") || handle.includes("s") ? bottom - top : bounds.height,
    };
}

/** The box between two points, whichever way it was drawn. */
export function boxBetween(a: Point, b: Point): Bounds {
    return { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

/** What two boxes have in common, with no width or height when that is nothing. */
export function common(a: Bounds, b: Bounds): Bounds {
    const [left, top] = [Math.max(a.left, b.left), Math.max(a.top, b.top)];
    return {
        left, top,
        width: Math.max(0, Math.min(a.left + a.width, b.left + b.width) - left),
        height: Math.max(0, Math.min(a.top + a.height, b.top + b.height) - top),
    };
}

export function has(bounds: Bounds, point: Point): boolean {
    return point.x >= bounds.left && point.y >= bounds.top && point.x < bounds.left + bounds.width && point.y < bounds.top + bounds.height;
}

/** The container a control dropped at a point goes into: the front one there, or nothing for the form itself. */
export function containerAt(controls: readonly FormControl[], point: Point): FormControl | undefined {
    return controls.findLast(control => control.isShown && control.isContainer && has(control.bounds, point));
}

/** What a control drawn from a point is put in: the front container there, or the first around it that is no panel. It lies over the panels it is drawn on. */
export function drawnIn(controls: readonly FormControl[], all: ReadonlyMap<string, FormControl>, point: Point): FormControl | undefined {
    const front = containerAt(controls, point);
    return front && [front, ...ancestorsOf(front, all)].find(control => !control.isPanel);
}

/** The shown controls a box touches. */
export function touched(controls: readonly FormControl[], box: Bounds): FormControl[] {
    return controls.filter(({ isShown, bounds }) => isShown
        && bounds.left < box.left + box.width && box.left < bounds.left + bounds.width
        && bounds.top < box.top + box.height && box.top < bounds.top + bounds.height);
}

/** How much of a control's right and bottom sides stays whole in another size. */
const Edge = 4;

/** A stretch of a control's picture, and where it is drawn. */
export interface Cut {
    readonly from: number;
    readonly size: number;
    readonly to: number;
    readonly drawn: number;
}

/** A side of a control in another length: nothing is scaled. The far edge goes along, and what is before it is cut off, or its last line goes on. */
export function cutsOf(length: number, wanted: number): Cut[] {
    if (length === wanted) {
        return [{ from: 0, size: length, to: 0, drawn: length }];
    }
    const edge = Math.floor(Math.min(Edge, length / 2, wanted / 2));
    const body = Math.min(length, wanted) - edge;
    return [
        { from: 0, size: body, to: 0, drawn: body },
        ...(wanted > length ? [{ from: Math.max(0, body - 1), size: 1, to: body, drawn: wanted - length }] : []),
        { from: length - edge, size: edge, to: wanted - edge, drawn: edge },
    ];
}
