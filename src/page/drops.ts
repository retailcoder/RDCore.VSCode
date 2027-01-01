// Where a drag lands: the container under the mouse, the slot the mouse means in it, what is drawn, when the platform is asked, and what is sent once the
// user lets go. The platform alone knows how a panel places its controls: its slots say it. No page API here, so the tests run it.
import { type Bounds, type DropResult, type DropSlot, type EditAction, type FormControl, type FormItself, type Move, type Picture, type ToolboxClass, keyOf } from "../designer";
import { type Point, ancestorsOf, has, originAt, snap, touched } from "./layout";

/** The form or a control of it, as something that holds controls. */
export type Container = FormControl | FormItself;

type Size = Pick<Bounds, "width" | "height">;

/** One drag: the form as it was when it began, and what is dragged. */
export interface Drag {
    readonly form: FormItself;
    /** Back to front, as the picture has them. */
    readonly controls: readonly FormControl[];
    readonly all: ReadonlyMap<string, FormControl>;
    /** The controls dragged, in the order they land in, or none for a new control of a class. */
    readonly dragged: readonly FormControl[];
    readonly tool?: ToolboxClass;
    /** Where each is as the drag begins, and which of them the grid places: the others keep their distance from it. */
    readonly starts: readonly Bounds[];
    readonly lead: number;
    /** Where the mouse was. */
    readonly from: Point;
}

/** What the platform was asked during a drag, by container (containerKey): nothing yet, or its answer. */
export type Answers = ReadonlyMap<string, DropResult | undefined>;

/** What a drag shows with the mouse at a point. */
export interface Plan {
    /** The container the mouse is in, and the part of it that shows: nothing where nothing can be dropped. */
    readonly container?: Container;
    readonly into?: Bounds;
    /** The cell the controls would be in, where there are several. */
    readonly cell?: Bounds;
    /** Whether letting go here changes nothing, and the platform's reason. */
    readonly isRefused: boolean;
    readonly problem?: string;
    /** Where the dragged controls are drawn: on the grid, or just under the mouse. */
    readonly carried: readonly Bounds[];
    /** Where the lead is from what it counts from, when it goes where it is let go. */
    readonly at?: Point;
    /** Where the dragged controls land, and where the others go to make room. */
    readonly place: readonly Bounds[];
    readonly moves: readonly Move[];
    /** The container's picture without its controls, where they make room. */
    readonly backdrop?: Picture;
}

/** A control of the picture that is in a panel, or over it. */
export interface Piece {
    readonly key: string;
    readonly bounds: Bounds;
    readonly isDragged: boolean;
}

/** A panel the dragged controls leave, without them: where the others go to close it up, and its picture without its controls. */
export interface Left {
    readonly container: FormControl;
    readonly moves: readonly Move[];
    readonly backdrop: Picture;
}

// one list for every plan without places or moves: what is drawn of it is the same.
const None: readonly never[] = [];

/** What letting go does: nothing, wait for the platform's answer, or an action, and where the controls are until then. */
export type Release =
    | { readonly kind: "none"; readonly problem?: string }
    | { readonly kind: "wait" }
    | { readonly kind: "send"; readonly action: EditAction; readonly landing: readonly Bounds[] };

/** A container and the page of it that shows: the platform is asked about each once. */
export function containerKey(container: Container): string {
    return `${keyOf(container.control)}/${container.selectedPage ?? ""}`;
}

/** The part of a container that shows its controls. */
export function visiblePart(container: Container): Bounds {
    return container.client ?? container.bounds;
}

/**
 * The selected controls a drag takes, in the order the form's text has them, which is the one they land in: those that move or go from slot to slot,
 * without the ones that go along inside a container that is taken too.
 */
export function takeable(selected: readonly FormControl[], controls: readonly FormControl[], all: ReadonlyMap<string, FormControl>): FormControl[] {
    const taken = new Set(selected.filter(control => control.canMove || control.isPlaced).map(control => keyOf(control.control)));
    return controls.filter(control => taken.has(keyOf(control.control)) && !ancestorsOf(control, all).some(container => taken.has(keyOf(container.control))));
}

/** The front container at a point, or the form: never a dragged one, nor one inside it. */
export function targetAt({ form, controls, all, dragged }: Drag, point: Point): Container | undefined {
    const keys = new Set(dragged.map(control => keyOf(control.control)));
    return controls.findLast(control => control.isShown && control.isContainer && has(visiblePart(control), point)
        && ![control, ...ancestorsOf(control, all)].some(one => keys.has(keyOf(one.control))))
        ?? (has(form.bounds, point) ? form : undefined);
}

export function slotAt({ slots }: DropResult, point: Point): DropSlot | undefined {
    return slots.find(({ zone }) => has(zone, point));
}

/**
 * Whether the controls stay in their own container and just move in it, as on a platform without panels: nothing has to be asked. Each stays in what holds
 * it, and keeps its place among the others.
 */
function staysIn({ dragged, lead }: Drag, container: Container): boolean {
    return dragged.length > 0 && dragged.every(control => control.canMove) && isIn(dragged[lead], container) && !container.isPanel && !container.cells?.length;
}

function isIn(control: FormControl, container: Container): boolean {
    return keyOf(control.parent) === keyOf(container.control) && control.page === container.selectedPage;
}

/** What the picture has in a panel and over it, back to front: what is inside a control is in its piece. */
export function piecesOf({ controls, all, dragged }: Pick<Drag, "controls" | "all" | "dragged">, container: FormControl): Piece[] {
    const keys = new Set(dragged.map(control => keyOf(control.control)));
    const area = visiblePart(container);
    return touched(controls.slice(controls.indexOf(container) + 1), area).filter(control => (isIn(control, container) || !ancestorsOf(control, all).some(one => one === container || keys.has(keyOf(one.control)))))
        .map(({ control, bounds }) => ({ key: keyOf(control), bounds, isDragged: keys.has(keyOf(control)) }));
}

/** The container to ask the platform about with the mouse at a point: one entered for the first time. */
export function toAsk(drag: Drag, answers: Answers, point: Point): Container | undefined {
    const container = targetAt(drag, point);
    return container && !staysIn(drag, container) && !answers.has(containerKey(container)) ? container : undefined;
}

/**
 * What to ask about as the drag begins: what holds the controls once they leave their panels, as the size they have there shows as soon as they are out, and
 * the panels themselves, which close up then.
 */
export function toAskFirst(drag: Pick<Drag, "all" | "dragged" | "form">): Container[] {
    const placed = drag.dragged.find(control => control.isPlaced);
    return placed ? [ancestorsOf(placed, drag.all).find(container => !container.isPanel) ?? drag.form, ...panelsLeft(drag)] : [];
}

// the panels that hold dragged controls and place them in a row: no message says how a DockPanel closes up.
function panelsLeft({ all, dragged }: Pick<Drag, "all" | "dragged">): FormControl[] {
    return [...new Set(dragged.map(control => control.parent && all.get(keyOf(control.parent))).filter(panel => !!panel))].filter(panel => panel.placesControls);
}

// the last slot of a panel is after all the others, which are then where they go without the dragged controls. Nothing where it isn't among the slots, as the
// part of the panel that shows ends before it, nor where the platform doesn't say where the others go, as in a very full panel.
function lastSlot({ controls, dragged }: Drag, panel: FormControl, slots: readonly DropSlot[]): DropSlot | undefined {
    const inside = controls.filter(control => control.isPlaced && isIn(control, panel));
    const others = inside.filter(control => !dragged.includes(control));
    const last = slots.find(({ slot }) => slot === others.length);
    const isFollowed = inside.slice(inside.findIndex(control => dragged.includes(control))).some(control => others.includes(control));
    return last && (last.moves.length > 0 || !isFollowed) ? last : undefined;
}

/** The panels the dragged controls leave as the plan is, closed up; none where letting go changes nothing. */
export function leftBy(drag: Drag, answers: Answers, { container, isRefused, backdrop }: Plan): Left[] {
    if (!container || isRefused) {
        return [];
    }
    const panels = panelsLeft(drag);
    return panels.flatMap(panel => {
        const answer = answers.get(containerKey(panel));
        const last = answer && lastSlot(drag, panel, answer.slots);
        // two panels where one is drawn in the other, or over it, don't both move what they have.
        const isUnder = container.control === null || ancestorsOf(panel, drag.all).includes(container as FormControl);
        const isFree = [...panels.filter(other => other !== panel), ...(isUnder && !backdrop ? [] : [container])].every(other => !meet(visiblePart(panel), visiblePart(other)));
        return last && answer.backdrop && isFree ? [{ container: panel, moves: last.moves, backdrop: answer.backdrop }] : [];
    });
}

function meet(a: Bounds, b: Bounds): boolean {
    return a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
}

// the dragged boxes moved with the mouse, the lead on the grid that starts at an origin; without one, just under the mouse. In another size, the mouse
// holds the lead by the same part of it, and the others keep their distance.
function carriedTo({ starts, lead, from }: Drag, point: Point, origin: Point | undefined, grid: number, sizes: readonly Size[] = starts): Bounds[] {
    const { left, top, width, height } = starts[lead];
    const to = {
        x: point.x - (from.x - left) * (width > 0 ? sizes[lead].width / width : 1),
        y: point.y - (from.y - top) * (height > 0 ? sizes[lead].height / height : 1),
    };
    const [dx, dy] = origin ? [snap(to.x, origin.x, grid) - left, snap(to.y, origin.y, grid) - top] : [to.x - left, to.y - top];
    return starts.map((box, index) => ({ left: box.left + dx, top: box.top + dy, width: sizes[index].width, height: sizes[index].height }));
}

// the size of each dragged control where it is free: its panel's no more. It is the same in every free place, so any answer that has one tells it.
function freeSizes({ starts }: Drag, answers: Answers): readonly Size[] | undefined {
    for (const answer of answers.values()) {
        const place = answer?.slots.find(slot => slot.isFree && slot.place.length === starts.length)?.place;
        if (place) {
            return place;
        }
    }
    return undefined;
}

/** What to draw with the mouse at a point, or outside all that can be dropped on. */
export function planAt(drag: Drag, answers: Answers, point: Point, isOutside: boolean, grid: number): Plan {
    const container = isOutside ? undefined : targetAt(drag, point);
    // a control has the size its panel gives it over that panel, and its own one everywhere else: it doesn't change from panel to panel.
    const isHome = container !== undefined && drag.dragged.length > 0 && drag.dragged.every(control => isIn(control, container));
    const loose = { carried: carriedTo(drag, point, undefined, grid, isHome ? undefined : freeSizes(drag, answers)), place: None, moves: None };
    if (!container) {
        return { ...loose, isRefused: true };
    }

    const free = (origin: Point) => {
        const carried = carriedTo(drag, point, origin, grid, freeSizes(drag, answers));
        const { left, top } = carried[drag.lead];
        return { carried, at: { x: left - origin.x, y: top - origin.y }, place: carried, moves: None };
    };
    const shown = { container, into: visiblePart(container), isRefused: false };
    const answer = answers.get(containerKey(container));
    if (!answer) {
        // the container's outline shows at once; where controls go anywhere in it, so do they.
        return { ...shown, ...(container.placesControls ? loose : free(originAt(container, point))) };
    }

    const { problem } = answer;
    const slot = problem === null ? slotAt(answer, point) : undefined;
    if (!slot) {
        return { ...shown, ...loose, isRefused: true, problem: problem ?? undefined };
    }
    return slot.isFree
        ? { ...shown, ...free(slot.origin ? { x: slot.origin.left, y: slot.origin.top } : originAt(container, point)), cell: cellOf(container, slot) }
        : { ...shown, ...loose, place: slot.place, moves: slot.moves, backdrop: answer.backdrop ?? undefined };
}

// the cell itself: the zone of a slot at the side of a grid is larger.
function cellOf({ cells }: Container, { origin, zone }: DropSlot): Bounds | undefined {
    return cells?.length ? cells.find(cell => cell.left === origin?.left && cell.top === origin.top) ?? zone : undefined;
}

/** What letting go at a point does. */
export function releaseAt(drag: Drag, answers: Answers, point: Point, isOutside: boolean, grid: number): Release {
    const { container, isRefused, problem, place, carried } = planAt(drag, answers, point, isOutside, grid);
    if (!container || isRefused) {
        return { kind: "none", problem };
    }

    const answer = answers.get(containerKey(container));
    const slot = answer && slotAt(answer, point);
    const stays = staysIn(drag, container);
    if (!stays && !slot) {
        return { kind: "wait" };
    }

    const isFree = stays || slot!.isFree;
    const landing = place.length > 0 ? place : carried;
    const own = drag.dragged.length > 0 && drag.dragged.every(control => isIn(control, container));
    if (own && drag.dragged.every((control, index) => isFree === !control.isPlaced && sameBox(drag.starts[index], landing[index]))) {
        return { kind: "none" };
    }
    // in a free place of the container they are all in, the controls just move: their order in it doesn't change.
    if (stays || (own && isFree && !container.cells?.length && drag.dragged.every(control => control.canMove))) {
        return { kind: "send", action: { kind: "place", moves: drag.dragged.map(({ control }, index) => ({ control, ...landing[index] })) }, landing };
    }

    const { control, selectedPage: page } = container;
    const [left, top] = [Math.min(...landing.map(box => box.left)), Math.min(...landing.map(box => box.top))];
    const action: EditAction = drag.tool
        ? {
            kind: "add", className: drag.tool.className, container: control, page, slot: slot!.slot, left, top, width: null, height: null,
        }
        : { kind: "move", controls: drag.dragged.map(one => one.control), container: control, page, slot: slot!.slot, left, top };
    return { kind: "send", action, landing };
}

function sameBox(a: Bounds, b: Bounds): boolean {
    return a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;
}
