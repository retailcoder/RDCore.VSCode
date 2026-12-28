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

export function has(bounds: Bounds, point: Point): boolean {
    return point.x >= bounds.left && point.y >= bounds.top && point.x < bounds.left + bounds.width && point.y < bounds.top + bounds.height;
}

/** The container a control dropped at a point goes into: the front one there, or nothing for the form itself. */
export function containerAt(controls: readonly FormControl[], point: Point): FormControl | undefined {
    return controls.findLast(control => control.isShown && control.isContainer && has(control.bounds, point));
}

/** The shown controls a box touches. */
export function touched(controls: readonly FormControl[], box: Bounds): FormControl[] {
    return controls.filter(({ isShown, bounds }) => isShown
        && bounds.left < box.left + box.width && box.left < bounds.left + bounds.width
        && bounds.top < box.top + box.height && box.top < bounds.top + bounds.height);
}
