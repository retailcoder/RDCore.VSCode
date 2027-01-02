// The dots where controls snap, drawn over the picture: a repeated pattern for the form and for each container, with the controls' boxes masked out.
import { type Bounds, type FormControl, type FormItself } from "../designer";
import { setAttributes } from "./dom";
import { GridSize, gridAreas } from "./layout";

const Svg = "http://www.w3.org/2000/svg";

function shape(tag: string, attributes: Record<string, string | number>, ...content: SVGElement[]): SVGElement {
    const element = document.createElementNS(Svg, tag) as SVGElement;
    setAttributes(element, attributes);
    element.append(...content);
    return element;
}

const rect = ({ left, top, width, height }: Bounds, attributes: Record<string, string>) => shape("rect", { x: left, y: top, width, height, ...attributes });

export class GridDots {
    // it takes no mouse (designer.css), and a screen reader doesn't hear it.
    readonly element = shape("svg", { class: "grid", "aria-hidden": "true", focusable: "false", width: 0, height: 0 });

    /** Draws the dots of a form's picture, or none with no form. */
    show(form: FormItself | undefined, controls: readonly FormControl[]): void {
        const areas = form ? gridAreas(form, controls) : [];
        setAttributes(this.element, {
            width: Math.max(0, ...areas.map(({ area }) => area.left + area.width)),
            height: Math.max(0, ...areas.map(({ area }) => area.top + area.height)),
        });
        this.element.replaceChildren(...areas.flatMap(({ origin, area, holes }, index) => [
            shape("defs", {},
                shape("pattern", { id: `grid-dots-${index}`, x: origin.x, y: origin.y, width: GridSize, height: GridSize, patternUnits: "userSpaceOnUse" },
                    shape("rect", { class: "dot", width: 1, height: 1 })),
                shape("mask", { id: `grid-holes-${index}`, maskUnits: "userSpaceOnUse", x: area.left, y: area.top, width: area.width, height: area.height },
                    rect(area, { fill: "white" }),
                    ...holes.map(hole => rect(hole, { fill: "black" })))),
            rect(area, { fill: `url(#grid-dots-${index})`, mask: `url(#grid-holes-${index})` }),
        ]));
    }
}
