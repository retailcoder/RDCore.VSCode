// A panel while it makes room for what is dragged over it: its picture without its controls, and over it each control, cut out of the form's picture, so
// that it can be elsewhere. At rest it looks like the picture it covers.
import { type Bounds, type Move, type Picture, keyOf } from "../designer";
import { el } from "./dom";
import { type Piece } from "./drops";
import { setBox } from "./editing";
import { cutsOf } from "./layout";

interface Cutout extends Piece {
    readonly canvas: HTMLCanvasElement;
    size: string;
}

export class Room {
    readonly element = el("div", { class: "room", "aria-hidden": "true" });
    private readonly pieces: readonly Cutout[];
    private readonly ratio: number;

    /** Whether it shows, or never will: it is opened once the browser has the backdrop, or there would be a hole for a moment. */
    state: "opening" | "open" | "failed" = "opening";

    /** The picture of the form and the dots over it, the panel's part that shows with its backdrop, the pieces from back to front, and what to do once it is open. */
    constructor(private readonly image: HTMLImageElement, grid: Node, area: Bounds, backdrop: Picture, pieces: readonly Piece[], changed: () => void) {
        this.ratio = image.naturalWidth / image.offsetWidth || 1;
        this.pieces = pieces.map(piece => ({ ...piece, canvas: el("canvas", { class: "piece", "data-key": piece.key }), size: "" }));
        this.element.hidden = true;
        setBox(this.element, area);
        for (const piece of this.pieces) {
            const { left, top } = this.onPixels(piece.bounds);
            piece.canvas.style.left = `${left - area.left}px`;
            piece.canvas.style.top = `${top - area.top}px`;
            this.put(piece, piece.bounds);
        }
        const picture = el("img", { alt: "" });
        picture.src = `data:image/png;base64,${backdrop.png}`;
        setBox(picture, { left: 0, top: 0, width: area.width, height: area.height });
        const dots = el("div", {}, grid.cloneNode(true));
        setBox(dots, { left: -area.left, top: -area.top, width: 0, height: 0 });
        this.element.append(picture, dots, ...this.pieces.map(({ canvas }) => canvas));
        picture.decode().then(() => {
            this.element.hidden = false;
            this.state = "open";
            // drawn once with each control in its place, for the first move to slide from there.
            void this.element.offsetWidth;
        }, () => (this.state = "failed")).then(changed);
    }

    /** Puts the controls where they make room, each without a move in its own place, and takes the dragged ones out; or all in their own places. */
    make(moves: readonly Move[] | undefined): void {
        if (this.state !== "open") {
            return;
        }
        const places = new Map(moves?.map(move => [keyOf(move.control), move]));
        for (const piece of this.pieces) {
            piece.canvas.hidden = piece.isDragged && moves !== undefined;
            this.put(piece, places.get(piece.key) ?? piece.bounds);
        }
    }

    /** Once the controls are where they go. */
    async slid(): Promise<void> {
        await Promise.allSettled((this.element.getAnimations?.({ subtree: true }) ?? []).map(animation => animation.finished));
    }

    /** Puts the controls back in their places, and is gone once they are there. */
    async leave(): Promise<void> {
        this.make(undefined);
        await this.slid();
        this.element.remove();
    }

    // a move is a transform: the browser lays nothing out again.
    private put(piece: Cutout, { left, top, width, height }: Bounds): void {
        const { bounds, canvas } = piece;
        canvas.style.transform = `translate(${left - bounds.left}px, ${top - bounds.top}px)`;
        const size = `${width}/${height}`;
        if (size !== piece.size) {
            piece.size = size;
            this.cut(piece, width, height);
        }
    }

    private cut({ bounds, canvas }: Cutout, width: number, height: number): void {
        const { image, ratio } = this;
        const from = this.onPixels(bounds);
        const [across, down] = [Math.round(width * ratio), Math.round(height * ratio)];
        [canvas.width, canvas.height] = [across, down];
        canvas.style.width = `${across / ratio}px`;
        canvas.style.height = `${down / ratio}px`;
        const context = canvas.getContext("2d")!;
        for (const x of cutsOf(Math.round(bounds.width * ratio), across)) {
            for (const y of cutsOf(Math.round(bounds.height * ratio), down)) {
                if (x.size > 0 && y.size > 0) {
                    context.drawImage(image, from.left * ratio + x.from, from.top * ratio + y.from, x.size, y.size, x.to, y.to, x.drawn, y.drawn);
                }
            }
        }
    }

    // the corner of a control on whole dots of the picture, or its cutout would be blurred.
    private onPixels({ left, top }: Bounds): { readonly left: number; readonly top: number } {
        return { left: Math.round(left * this.ratio) / this.ratio, top: Math.round(top * this.ratio) / this.ratio };
    }
}
