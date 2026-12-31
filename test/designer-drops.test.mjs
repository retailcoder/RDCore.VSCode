// Where a drag lands, as the page runs it (out/drops.js, built by esbuild.mjs), on the stand-in's form with the four panels: node --test test/
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { answer } from "./standin/platform.mjs";

const require = createRequire(import.meta.url);
const { containerKey, planAt, releaseAt, slotAt, takeable, targetAt, toAsk } = require("../out/drops.js");
const { byKey, gridAreas } = require("../out/layout.js");
const { keepsPanels, namesPanel } = require("../out/designer.js");

const text = fs.readFileSync(new URL("standin/Panels.xaml", import.meta.url), "utf8");
const [form, ...controls] = answer("show", { text }).controls;
const all = byKey(controls);
const [stack, wrap, dock] = ["#0", "#1", "#2"].map(key => all.get(key));
const [grid, frame] = ["grdFields", "fraOptions"].map(name => all.get(name));
const tool = className => answer("toolbox", {}).classes.find(one => one.className === className);
const at = (x, y) => ({ x, y });
const nameOf = control => control?.control?.name || (control?.control ? `#${control.control.panel}` : control && "form");
const corners = boxes => boxes.map(({ left, top }) => [left, top]);

/** A drag of controls, held by the corner of the first. */
function dragOf(...names) {
    const dragged = takeable(names.map(name => all.get(name)), controls, all);
    const lead = dragged.indexOf(all.get(names[0]));
    const { left, top } = dragged[lead].bounds;
    return { form, controls, all, dragged, lead, from: at(left, top), starts: dragged.map(({ bounds }) => bounds) };
}

/** What the platform answered during a drag about containers. */
const answersTo = (drag, ...containers) => new Map(containers.map(container => [containerKey(container), {
    version: 7,
    result: answer("drop", { text, container: container.control, controls: drag.dragged.map(({ control }) => control), className: drag.tool?.className ?? null }),
}]));

const plan = (drag, answers, x, y) => planAt(drag, answers, at(x, y), false, 8);
const release = (drag, answers, x, y) => releaseAt(drag, answers, at(x, y), false, 8);

test("the front container under the mouse is the target, and the form where there is none", () => {
    const drag = dragOf("cmdFree");
    assert.deepEqual([[200, 180], [400, 100], [100, 100], [5, 5], [700, 5]].map(([x, y]) => nameOf(targetAt(drag, at(x, y)))), ["#0", "#1", "fraOptions", "form", undefined]);
    // the caption of a frame isn't where its controls show: a drop there is in what holds the frame.
    assert.equal(nameOf(targetAt(drag, at(20, 20))), "form");
});

test("a dragged container is never its own target, nor is one inside it", () => {
    const inner = { ...frame, control: { name: "fraInner", index: null }, parent: frame.control, bounds: { left: 30, top: 40, width: 60, height: 60 }, client: null };
    const nested = [...controls, inner];
    const drag = { ...dragOf("fraOptions"), controls: nested, all: byKey(nested) };
    assert.equal(nameOf(targetAt({ ...drag, dragged: [] }, at(50, 60))), "fraInner");
    assert.equal(nameOf(targetAt(drag, at(50, 60))), "form");
});

test("each container is asked about once, and not the form a control just moves on", () => {
    const drag = dragOf("cmdFree");
    assert.equal(toAsk(drag, new Map(), at(300, 230)), undefined);
    assert.equal(toAsk(drag, new Map(), at(200, 180)), stack);
    // the question is on its way, and then it is answered.
    assert.equal(toAsk(drag, new Map([[containerKey(stack), undefined]]), at(200, 180)), undefined);
    assert.equal(toAsk(drag, answersTo(drag, stack), at(200, 180)), undefined);
    // one that comes out of a panel goes to a slot of the form, and so does a new one.
    assert.equal(toAsk(dragOf("cmdOK"), new Map(), at(300, 230)), form);
    assert.equal(toAsk({ ...drag, dragged: [], tool: tool("CommandButton") }, new Map(), at(300, 230)), form);
});

test("before the answer, the container is outlined, and a control snaps in it only where it can go anywhere", () => {
    const drag = dragOf("cmdFree");
    const over = (x, y) => plan(drag, new Map(), x, y);
    assert.deepEqual(over(181, 27).into, stack.client);
    assert.deepEqual(corners(over(181, 27).carried), [[181, 27]]);
    assert.deepEqual(corners(over(131, 259).carried), [[128, 256]]);
    assert.deepEqual([over(181, 27), over(131, 259)].map(({ place, moves, isRefused }) => [place.length, moves.length, isRefused]), [[0, 0, false], [1, 0, false]]);
});

test("in a panel, the control stays under the mouse, and the plan has where it lands and where the others go", () => {
    const drag = dragOf("cmdFree");
    const { carried, place, moves, at: free } = plan(drag, answersTo(drag, stack), 190, 60);
    assert.deepEqual([corners(carried), corners(place), free], [[[190, 60]], [[184, 64]], undefined]);
    assert.deepEqual(moves.map(({ control, left, top }) => [control.name, left, top]), [["cmdCancel", 184, 104], ["cmdHelp", 184, 144]]);
});

test("a container of too many controls has the place only", () => {
    const drag = dragOf("cmdFree");
    const answers = answersTo(drag, stack);
    const { result } = answers.get("#0/");
    answers.set("#0/", { version: 7, result: { ...result, slots: result.slots.map(slot => ({ ...slot, moves: [] })) } });
    const { place, moves } = plan(drag, answers, 190, 60);
    assert.deepEqual([place.length, moves.length], [1, 0]);
});

test("where two zones have the mouse, the first slot is meant", () => {
    const zone = { left: 0, top: 0, width: 10, height: 10 };
    assert.equal(slotAt({ slots: [{ slot: 4, zone }, { slot: 5, zone }], problem: null }, at(5, 5)).slot, 4);
    assert.equal(slotAt({ slots: [{ slot: 4, zone }], problem: null }, at(10, 5)), undefined);
});

test("in a grid, the control snaps from the corner of the cell under the mouse, which is outlined", () => {
    const drag = dragOf("cmdFree");
    const { carried, at: from, cell } = plan(drag, answersTo(drag, grid), 141, 259);
    // the cell begins at 120, 248: 21 from it is nearest to 24, and 11 to 8.
    assert.deepEqual([corners(carried), from], [[[144, 256]], { x: 24, y: 8 }]);
    assert.deepEqual(cell, { left: 120, top: 240, width: 192, height: 88 });
});

test("letting go sends the slot, with the version of the text it was answered for", () => {
    const drag = dragOf("cmdFree");
    const into = (container, x, y) => {
        const { action, version } = release(drag, answersTo(drag, container), x, y);
        assert.equal(version, 7);
        assert.deepEqual([action.kind, action.controls, action.container, action.page], ["move", [all.get("cmdFree").control], container.control, null]);
        return [action.slot, action.left, action.top];
    };
    assert.deepEqual(into(stack, 190, 60), [1, 184, 64]);
    assert.deepEqual(into(wrap, 440, 70)[0], 4);
    assert.deepEqual(into(dock, 460, 160)[0], 0);
    assert.deepEqual(into(dock, 461, 299), [4, 464, 296]);
    assert.deepEqual(into(grid, 141, 259), [1, 144, 256]);
});

test("several controls land in the order of the text, and keep their distances in a free place", () => {
    const drag = dragOf("cmdHelp", "cmdFree", "cmdOK");
    assert.deepEqual(drag.dragged.map(nameOf), ["cmdFree", "cmdOK", "cmdHelp"]);
    const inGrid = release(drag, answersTo(drag, grid), 141, 259);
    // cmdHelp, under the mouse, goes to 144, 256; the box around all three begins at cmdFree's left and cmdOK's top.
    assert.deepEqual(corners(inGrid.landing), [[-24, 304], [144, 176], [144, 256]]);
    assert.deepEqual([inGrid.action.left, inGrid.action.top], [-24, 176]);
});

test("a control inside another that is dragged goes along with it", () => {
    assert.deepEqual(dragOf("fraOptions", "chkOne").dragged.map(nameOf), ["fraOptions"]);
});

test("before the answer, letting go waits; outside everything, or where it was, it does nothing", () => {
    const drag = dragOf("cmdOK");
    assert.deepEqual(release(drag, new Map(), 400, 100), { kind: "wait" });
    assert.equal(releaseAt(drag, answersTo(drag, stack), at(190, 100), true, 8).kind, "none");
    assert.equal(release(drag, answersTo(drag, stack), 185, 30).kind, "none");
    assert.equal(release(drag, answersTo(drag, stack), 185, 100).kind, "send");
});

test("a control that moves on the form, or in the middle of the panel it is in, is placed as without panels", () => {
    const onForm = release(dragOf("cmdFree"), new Map(), 35, 163);
    assert.deepEqual([onForm.action.kind, corners(onForm.action.moves)], ["place", [[32, 160]]]);
    const drag = dragOf("cmdMiddle");
    const inMiddle = release(drag, answersTo(drag, dock), 461, 299);
    assert.deepEqual([inMiddle.action.kind, corners(inMiddle.action.moves)], ["place", [[464, 296]]]);
    // one docked there before isn't in a free place yet.
    const docked = dragOf("lstPlaces");
    assert.equal(release(docked, answersTo(docked, dock), 461, 299).action.kind, "move");
});

test("a container that refuses the controls says why, and takes nothing", () => {
    const drag = { form, controls, all, dragged: [], tool: tool("Line"), starts: [{ left: 0, top: 0, width: 80, height: 1 }], lead: 0, from: at(0, 0) };
    const { isRefused, problem, into } = plan(drag, answersTo(drag, stack), 190, 60);
    assert.deepEqual([isRefused, into], [true, stack.client]);
    assert.match(problem, /Line/);
    assert.deepEqual(release(drag, answersTo(drag, stack), 190, 60), { kind: "none", problem });
});

test("a new control has the size the user drew, or its class's own", () => {
    const box = { left: 184, top: 60, width: 40, height: 20 };
    const drag = { form, controls, all, dragged: [], tool: tool("CommandButton"), starts: [box], lead: 0, from: at(184, 60) };
    const sizeOf = more => {
        const { action } = release({ ...drag, ...more }, answersTo(drag, stack), 184, 60);
        assert.deepEqual([action.kind, action.className, action.slot], ["add", "CommandButton", 1]);
        return [action.width, action.height];
    };
    assert.deepEqual(sizeOf({}), [null, null]);
    assert.deepEqual(sizeOf({ drawn: { width: 40, height: 20 } }), [40, 20]);
});

test("the grid's dots begin at the corner of each cell, and a panel that places its controls has none", () => {
    const origins = gridAreas(form, controls).map(({ origin }) => `${origin.x},${origin.y}`);
    assert.deepEqual(origins, ["0,0", "18,32", "24,248", "120,248", "24,328", "120,328", "328,152"]);
});

test("a panel keeps its number through an action that writes values only", () => {
    const set = property => ({ kind: "set", controls: [stack.control], property, value: "8" });
    assert.deepEqual([set("Spacing"), set("Name"), { kind: "place", moves: [] }, { kind: "delete", controls: [] }].map(keepsPanels), [true, false, true, false]);
    assert.deepEqual([{ controls: [frame.control] }, { controls: [], container: stack.control }, { action: set("Spacing") }].map(namesPanel), [false, true, true]);
});
