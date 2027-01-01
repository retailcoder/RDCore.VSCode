// Where things go on the form designer's page, as the page runs it (out/layout.js, built by esbuild.mjs): node --test test/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { byKey, containerAt, heldAt, movable, moved, originOf, resized, step, touched, withMoves } = createRequire(import.meta.url)("../out/layout.js");

const id = name => ({ name, index: null });
const box = (left, top, width, height) => ({ left, top, width, height });
const control = (name, bounds, more = {}) => ({
    control: id(name), className: "Any", parent: null, page: null, bounds, isShown: true, isContainer: false, canMove: true, canResize: true, pages: [], selectedPage: null, standIn: null, ...more,
});

// a frame whose children count from 3, 5 inside its corner, with a button in it, beside a box of the form's.
const frame = control("fra", box(20, 30, 100, 80), { isContainer: true, inside: { left: 23, top: 35 } });
const button = control("cmd", box(33, 45, 40, 20), { parent: id("fra") });
const other = control("txt", box(150, 10, 50, 21));
const controls = [frame, button, other];
const all = byKey(controls);

test("a drag puts the control under the mouse on its container's grid, and the others keep their distance from it", () => {
    const [lead, along] = moved(button, [button, other], { x: 9, y: 1 }, originOf(frame), 8);

    // 33 + 9 is 19 from the frame's children's origin, and the nearest line is at 16: the button is at 39, not at 40, a line of the form's grid.
    assert.deepEqual(lead, { control: id("cmd"), ...box(39, 43, 40, 20) });
    assert.deepEqual(along, { control: id("txt"), ...box(156, 8, 50, 21) });
});

test("without the grid, a drag moves by whole pixels, even a control that isn't at one", () => {
    const at = control("lbl", box(10.4, 7, 253.5, 17));
    assert.deepEqual(moved(at, [at], { x: 5, y: 0 }, { x: 0, y: 0 }, 1)[0], { control: id("lbl"), ...box(15, 7, 253.5, 17) });
});

test("a box is held by the same part of it where it is now", () => {
    assert.deepEqual(heldAt(box(184, 64, 96, 32), box(16, 152, 96, 32), { x: 194, y: 74 }), { x: 26, y: 162 });
    assert.deepEqual(heldAt(box(0, 0, 100, 40), box(200, 100, 50, 80), { x: 50, y: 10 }), { x: 225, y: 120 });
    // a line has no height to be held by a part of.
    assert.deepEqual(heldAt(box(0, 0, 100, 0), box(200, 100, 50, 0), { x: 50, y: 0 }), { x: 225, y: 100 });
});

test("a handle moves its own sides, and the size of a side it doesn't hold keeps its decimals", () => {
    const bounds = box(16, 16, 253.5, 21.25);
    const by = { x: 10, y: 10 };
    const origin = { x: 0, y: 0 };
    assert.deepEqual(resized(bounds, "e", by, origin, 8), box(16, 16, 264, 21.25));
    assert.deepEqual(resized(bounds, "n", by, origin, 1), box(16, 26, 253.5, 11.25));
    assert.deepEqual(resized(box(16, 16, 40, 24), "nw", by, origin, 8), box(24, 24, 32, 16));
    // a side stops before the one across from it.
    assert.deepEqual(resized(box(16, 16, 40, 24), "w", { x: 500, y: 0 }, origin, 8), box(55, 16, 1, 24));
    assert.deepEqual(resized(box(16, 16, 40, 24), "s", { x: 0, y: -500 }, origin, 8), box(16, 16, 40, 1));
});

test("without a container, controls count from the form's client area, which is below its menu bar", () => {
    const form = { ...control("", box(0, 21, 300, 200)), control: null };
    assert.deepEqual(originOf(form), { x: 0, y: 21 });
    const at = control("cmd", box(16, 37, 40, 24));
    assert.equal(moved(at, [at], { x: 0, y: 7 }, originOf(form), 8)[0].top, 45);
});

test("an arrow key goes to the next line of the grid, from a line and from between two", () => {
    assert.equal(step(16, 0, 8, 1), 24);
    assert.equal(step(16, 0, 8, -1), 8);
    assert.equal(step(17, 0, 8, 1), 24);
    assert.equal(step(17, 0, 8, -1), 16);
    assert.equal(step(17.5, 3, 1, -1), 16.5);
});

test("a control inside a container that moves too isn't moved twice", () => {
    assert.deepEqual(movable([button, frame, other], all).map(({ control }) => control.name), ["fra", "txt"]);
    assert.deepEqual(movable([button, { ...frame, canMove: false }], all).map(({ control }) => control.name), ["cmd"]);
});

test("a container takes what is in it along, and the origin of its children", () => {
    const [movedFrame, movedButton, still] = withMoves(controls, [{ control: id("fra"), ...box(28, 30, 200, 80) }]);

    assert.deepEqual(movedFrame.bounds, box(28, 30, 200, 80));
    assert.deepEqual(movedFrame.inside, { left: 31, top: 35 });
    assert.deepEqual(movedButton.bounds, box(41, 45, 40, 20));
    assert.equal(still, other);
});

test("a control dropped on another goes in the front container there, never in one of a page that isn't shown", () => {
    const hidden = control("fraHidden", box(20, 30, 100, 80), { isContainer: true, isShown: false });
    const inner = control("pic", box(30, 40, 20, 20), { isContainer: true, parent: id("fra") });
    const nameAt = (x, y) => containerAt([frame, inner, button, hidden], { x, y })?.control.name;
    assert.equal(nameAt(35, 45), "pic");
    assert.equal(nameAt(60, 50), "fra");
    assert.equal(nameAt(120, 50), undefined);
});

test("a rectangle selects the shown controls it touches", () => {
    assert.deepEqual(touched(controls, box(110, 0, 41, 31)).map(({ control }) => control.name), ["fra", "txt"]);
    assert.deepEqual(touched([{ ...other, isShown: false }], box(0, 0, 500, 500)), []);
});
