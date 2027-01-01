// The designer on the stand-in's form with the four panels, for the tests of what a user does there.
import * as fs from "node:fs";
import { openDesigner } from "./designer.mjs";
import { answer } from "../standin/platform.mjs";

export const text = fs.readFileSync(new URL("../standin/Panels.xaml", import.meta.url), "utf8").replaceAll("\r\n", "\n");

/** The designer on the form with the four panels, and what a user sees and does there. */
export async function open(answerOf = answer, version = 5, more = {}) {
    const designer = await openDesigner([], { version, text, answer: answerOf, ...more });
    const { page } = designer;
    // nothing has a size on this page: the drawing is said to be as large as the form.
    page.one(".canvas").getBoundingClientRect = () => ({ left: 0, top: 0, right: 640, bottom: 632 });
    const placeOf = element => [Number.parseFloat(element.style.left), Number.parseFloat(element.style.top)];
    const shown = selector => (page.one(".drops").hidden ? [] : page.all(selector).filter(element => !element.hidden));
    return Object.assign(designer, {
        placeOf,
        at: key => placeOf(page.box(key)),
        /** The places drawn for what is dragged, and for the others, in the picture. */
        outlines(selector) {
            const [x, y] = placeOf(page.one(".clip"));
            return shown(selector).map(element => [placeOf(element)[0] + x, placeOf(element)[1] + y]);
        },
        into: () => shown(".into").map(placeOf)[0],
        /** How far a panel's control is from its place to make room: nothing where the panel hasn't made room, and null for one taken out. */
        aside(key) {
            const [piece] = page.all(".piece").filter(one => one.dataset.key === key && !one.parent.hidden);
            return piece && (piece.hidden ? null : piece.style.transform.match(/-?[\d.]+/g).map(Number));
        },
        /** Presses a control at its corner and drags it there, without letting go. */
        async drag(key, ...points) {
            const [clientX, clientY] = placeOf(page.box(key));
            page.press(page.box(key), { clientX, clientY });
            for (const [x, y] of points) {
                page.moveTo(x, y);
            }
            await designer.settle();
        },
        async letGo() {
            page.release();
            await designer.settle();
        },
        requests: name => designer.asked.filter(({ method }) => method === name),
        /** The names in a container, in the order of the text. */
        order: () => [...designer.text.matchAll(/Name="(\w+)"/g)].map(([, name]) => name),
        said: () => (page.one(".problem").hidden ? null : page.one(".problem").textContent),
        key: async (key, init) => (page.key(key, init), await designer.settle()),
    });
}

/** What the designer's bar says of what has to wait. */
export const waits = ({ page }) => [page.one(".waiting-text").textContent, page.one(".surface").classList.contains("waiting")];

/** The place and the size a control has in the text. */
export const placeIn = (designer, name) => designer.text.match(new RegExp(`Name="${name}"[^>]*`))[0].match(/ (?:Left|Top|Width|Height)="\d+"/g)?.join("").trim();
