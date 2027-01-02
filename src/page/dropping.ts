// A drag into the containers of a form, on a platform that has panels: draws what drops.ts decides, asks the platform, and sends the action. The boxes
// that are dragged carry their part of the picture; where they land and where the others go are outlines over it.
import { type Bounds, type DropResult, type Move, type FormControl, type Picture, type ToolboxClass, isPanelId, keyOf, titleOf } from "../designer";
import { type Container, type Drag, type Left, type Plan, containerKey, leftBy, piecesOf, planAt, releaseAt, takeable, toAsk, toAskFirst, visiblePart } from "./drops";
import { el } from "./dom";
import { type Point } from "./layout";
import { placeText, setBox } from "./editing";
import { Room } from "./room";
import type { Page, Turn } from "./main";

/** Where the mouse is on the picture, and whether that is out of the drawing, over the toolbox or the properties. */
export interface Spot extends Point {
    readonly isOutside: boolean;
}

/** What the drag shows beside what is dragged: a text, or nothing. */
export type Say = (at: Bounds, text: string | undefined, isRefused: boolean) => void;

export class Dropping {
    private drag: Drag | undefined;
    // whose turn the drag is: what it drops is done in it.
    private turn: Turn | undefined;
    private spot: Spot | undefined;
    private readonly answers = new Map<string, DropResult | undefined>();
    // which container each question was about; an answer to an older drag, or to a page before this one, is of none.
    private readonly questions = new Map<number, string>();
    private lastQuestion = Date.now();
    // the user let go before the platform answered: the action waits for its slot.
    private held = false;
    // the action is sent: what it does stays drawn until the picture shows it.
    private settling = false;
    private carried: HTMLElement[] | undefined;

    // the panel's name is on its outline: beside the mouse, it would cover the controls that make room.
    private readonly name = el("span", { class: "panel-name" });
    private readonly into = el("div", { class: "into" }, this.name);
    private readonly cell = el("div", { class: "cell" });
    // nothing is drawn out of the part of the container that shows.
    private readonly clip = el("div", { class: "clip" });
    private corner: Point = { x: 0, y: 0 };
    private readonly landings: HTMLElement[] = [];
    // what is drawn beside the dragged boxes: while the mouse stays in a slot, nothing of it is touched.
    private plan: Plan | undefined;
    // the panels the dragged controls leave, which close up.
    private left: readonly Left[] = [];
    // the panels that made room or closed up, by container, for as long as the drag lasts.
    private readonly rooms = new Map<string, Room>();
    // without a backdrop, one outline for each of the others, by its control.
    private readonly others = new Map<string, HTMLElement>();
    private readonly element = el("div", { class: "drops", "aria-hidden": "true" }, this.into, this.clip);

    constructor(private readonly page: Page, private readonly grid: () => number, private readonly say: Say) {
        this.element.hidden = true;
        this.clip.append(this.cell);
        page.surface.append(this.element);
    }

    /** Whether an action waits for the platform's answer, with the mouse up. */
    get isHeld(): boolean {
        return this.held;
    }

    /** Whether what was dropped goes to a place that the page doesn't know yet, in a container that places its controls. */
    get isArranging(): boolean {
        return (this.held || this.settling) && this.plan?.at === undefined;
    }

    /** Begins a drag of controls, by the one under the mouse. */
    take(turn: Turn, controls: readonly FormControl[], leadKey: string, from: Point): void {
        this.clear();
        const { page } = this;
        const dragged = takeable(controls, page.controls, page.all);
        if (dragged.length > 0) {
            this.begin(turn, { dragged, starts: dragged.map(({ bounds }) => bounds), lead: Math.max(0, dragged.findIndex(({ control }) => keyOf(control) === leadKey)), from });
            if (this.drag) {
                toAskFirst(this.drag).forEach(container => this.ask(container));
            }
        }
    }

    /** Begins a drag of a new control, whose corner is at the mouse. */
    bring(turn: Turn, tool: ToolboxClass, from: Point): void {
        this.begin(turn, { dragged: [], tool, starts: [{ left: from.x, top: from.y, width: tool.width, height: tool.height }], lead: 0, from });
    }

    private begin(turn: Turn, drag: Omit<Drag, "form" | "controls" | "all">): void {
        this.clear();
        const { form, controls, all } = this.page;
        if (form) {
            this.turn = turn;
            this.drag = { ...drag, form, controls, all };
        }
    }

    /** The mouse is at a spot. */
    over(spot: Spot): void {
        if (!this.drag || this.held || this.settling) {
            return;
        }
        this.spot = spot;
        const container = spot.isOutside ? undefined : toAsk(this.drag, this.answers, spot);
        if (container) {
            this.ask(container);
        }
        this.draw();
    }

    private ask(container: Container): void {
        const key = containerKey(container);
        this.answers.set(key, undefined);
        this.questions.set(++this.lastQuestion, key);
        const { dragged, tool } = this.drag!;
        this.page.post({
            type: "drop", id: this.lastQuestion, container: container.control, page: container.selectedPage,
            controls: dragged.map(({ control }) => control), className: tool?.className ?? null,
        });
    }

    /** The platform's answer to a question. */
    answered(id: number, result: DropResult): void {
        const key = this.questions.get(id);
        if (key === undefined || !this.drag || this.settling) {
            return;
        }
        this.questions.delete(id);
        this.answers.set(key, result);
        if (this.spot) {
            // the answer may be about a panel the controls left: all is drawn again.
            this.plan = undefined;
            this.draw();
        }
        if (this.held) {
            this.page.attempt(() => this.letGo());
        }
    }

    /** The user let go. */
    letGo(): void {
        const { drag, spot, page } = this;
        if (!drag || !spot) {
            this.cancel();
            return;
        }

        const release = releaseAt(drag, this.answers, spot, spot.isOutside, this.grid());
        if (release.kind === "wait") {
            if (!this.held) {
                this.held = true;
                page.hold();
            }
            return;
        }
        if (release.kind === "send") {
            this.settling = true;
            this.into.hidden = this.cell.hidden = true;
            this.carry(release.landing);
            // the others can be pressed where they made room, as that is where they are seen.
            const others = [this.plan!, ...this.left].flatMap(({ container, moves }) => (container && this.rooms.get(containerKey(container))?.state === "open" ? moves : []));
            page.place([...drag.dragged.map(({ control }, index) => ({ control, ...release.landing[index] })), ...others]);
            this.hush();
            try {
                this.turn!.edit(release.action);
            } catch (error) {
                // nothing was sent: all goes back.
                this.cancel();
                throw error;
            }
        } else {
            this.clear();
        }
        this.unhold();
        if (release.kind === "none" && release.problem) {
            page.say(release.problem);
        }
    }

    /** Puts everything back. */
    cancel(): void {
        this.clear();
        this.unhold();
    }

    /** The picture has what was sent, or never will. */
    settled(): void {
        if (this.settling) {
            this.clear();
        }
    }

    /**
     * The page has a new picture: what was dropped stays drawn until the browser shows it, or the control would be gone from both places for a moment.
     * A panel without a name has another number in the new picture, so its box is let go of at once.
     */
    settledWith(image: HTMLImageElement): void {
        const { drag } = this;
        if (!this.settling || drag!.dragged.some(({ control }) => isPanelId(control))) {
            this.settled();
            return;
        }
        const settle = () => this.drag === drag && this.settled();
        Promise.allSettled([image.decode(), ...[...this.rooms.values()].map(room => room.slid())]).then(settle);
    }

    private hush(): void {
        this.say({ left: 0, top: 0, width: 0, height: 0 }, undefined, false);
    }

    private unhold(): void {
        if (this.held) {
            this.held = false;
            this.page.release();
        }
    }

    private clear(): void {
        const [wasMoving, wasDropped] = [this.carried !== undefined, this.settling];
        this.drag = this.spot = undefined;
        this.settling = false;
        this.answers.clear();
        this.questions.clear();
        this.carried?.forEach(box => {
            box.classList.remove("carried");
            box.style.backgroundImage = "";
        });
        this.carried = undefined;
        this.plan = undefined;
        this.left = [];
        // once the picture has the drop, the controls are in it where they made room; given up, they go back.
        this.rooms.forEach(room => (wasDropped ? room.element.remove() : void room.leave()));
        this.rooms.clear();
        this.element.hidden = true;
        this.hush();
        this.landings.splice(0).forEach(outline => outline.remove());
        this.others.forEach(outline => outline.remove());
        this.others.clear();
        this.page.surface.classList.remove("placing");
        document.body.classList.remove("refusing");
        if (wasMoving || wasDropped) {
            this.page.place([]);
        }
    }

    private draw(): void {
        const plan = planAt(this.drag!, this.answers, this.spot!, this.spot!.isOutside, this.grid());
        this.carry(plan.carried);
        // a box that goes to a slot is lighter, so that the place it covers shows.
        this.page.surface.classList.toggle("placing", plan.into !== undefined && plan.at === undefined);
        document.body.classList.toggle("refusing", plan.isRefused);
        const was = this.plan;
        this.plan = plan;
        if (!was || was.into !== plan.into || was.cell !== plan.cell || was.isRefused !== plan.isRefused) {
            this.showContainer(plan);
        }
        // a control that goes anywhere is its own outline, and a new one has none yet.
        const [before, landing] = [was, plan].map(one => (one?.at && !this.drag!.tool ? [] : one?.place ?? []));
        if (!was || was.into !== plan.into || (before !== landing && before.length + landing.length > 0)) {
            this.showLandings(landing, plan.at !== undefined);
        }
        if (!was || was.into !== plan.into || was.isRefused !== plan.isRefused || was.moves !== plan.moves || was.backdrop !== plan.backdrop) {
            this.makeRoom(plan);
        }
        const text = plan.problem ?? (plan.at && placeText(plan.at.x, plan.at.y));
        this.say(plan.carried[this.drag!.lead], text, plan.isRefused);
    }

    // the dragged boxes at these places, each with its part of the picture; a new control has no box yet.
    private carry(places: readonly Bounds[]): void {
        const { page } = this;
        const { dragged, starts } = this.drag!;
        if (dragged.length === 0) {
            return;
        }
        if (!this.carried) {
            this.carried = [];
            for (const { control } of dragged) {
                const box = page.box(keyOf(control));
                if (box) {
                    this.carried.push(box);
                    box.classList.add("carried");
                    box.style.backgroundImage = `url("${page.image.src}")`;
                }
            }
        }
        // in another size, a control's part of the picture is stretched with it.
        for (const [index, { control }] of dragged.entries()) {
            const box = page.box(keyOf(control));
            const { left, top, width, height } = starts[index];
            const [across, down] = [width > 0 ? places[index].width / width : 1, height > 0 ? places[index].height / height : 1];
            if (box) {
                box.style.backgroundSize = `${page.image.offsetWidth * across}px ${page.image.offsetHeight * down}px`;
                box.style.backgroundPosition = `${-left * across}px ${-top * down}px`;
            }
        }
        page.place(dragged.map(({ control }, index) => ({ control, ...places[index] })));
    }

    private showContainer({ container, into, cell, isRefused }: Plan): void {
        this.name.textContent = container?.isPanel ? titleOf(container as FormControl) : "";
        this.element.hidden = into === undefined;
        this.into.hidden = false;
        this.cell.hidden = cell === undefined;
        if (into) {
            this.corner = { x: into.left, y: into.top };
            setBox(this.into, into);
            setBox(this.clip, into);
            this.into.classList.toggle("refused", isRefused);
        }
        if (cell) {
            this.outline(this.cell, cell);
        }
    }

    // the panel under the mouse makes room, those the controls left close up, and the others are as they were.
    private makeRoom(plan: Plan): void {
        const { container, backdrop, moves } = plan;
        const room = container && backdrop && this.roomOf(container as FormControl, backdrop);
        this.left = leftBy(this.drag!, this.answers, plan);
        const going = new Map(this.left.map(left => [this.roomOf(left.container, left.backdrop), left.moves]));
        if (room) {
            going.set(room, moves);
        }
        for (const one of this.rooms.values()) {
            one.make(going.get(one));
        }
        this.showOthers(room && room.state !== "failed" ? [] : moves);
    }

    private roomOf(container: FormControl, backdrop: Picture): Room {
        const key = containerKey(container);
        const room = this.rooms.get(key);
        if (room) {
            return room;
        }
        const { page } = this;
        const made: Room = new Room(page.image, page.grid, visiblePart(container), backdrop, piecesOf(this.drag!, container), () => {
            if (this.rooms.get(key) === made && this.plan) {
                this.makeRoom(this.plan);
            }
        });
        this.rooms.set(key, made);
        page.surface.append(made.element);
        return made;
    }

    private showLandings(places: readonly Bounds[], isFree: boolean): void {
        while (this.landings.length < places.length) {
            this.landings.push(el("div", { class: "landing" }));
            this.clip.append(this.landings.at(-1)!);
        }
        for (const [index, outline] of this.landings.entries()) {
            outline.hidden = index >= places.length;
            outline.classList.toggle("free", isFree);
            if (!outline.hidden) {
                this.outline(outline, places[index]);
            }
        }
    }

    private showOthers(moves: readonly Move[]): void {
        const going = new Set<string>();
        for (const { control, ...place } of moves) {
            const key = keyOf(control);
            going.add(key);
            let outline = this.others.get(key);
            if (!outline) {
                outline = el("div", { class: "making-room" });
                this.clip.append(outline);
                this.others.set(key, outline);
            }
            outline.hidden = false;
            this.outline(outline, place);
        }
        for (const [key, outline] of this.others) {
            outline.hidden = !going.has(key);
        }
    }

    // a box of the picture, drawn in the clip.
    private outline(element: HTMLElement, { left, top, width, height }: Bounds): void {
        setBox(element, { left: left - this.corner.x, top: top - this.corner.y, width, height });
    }
}
