// Where a drag lands, as the page runs it (out/drops.js, built by esbuild.mjs), on the stand-in's form with the four panels: node --test test/
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { answer } from "./standin/platform.mjs";

const require = createRequire(import.meta.url);
const { containerKey, leftBy, piecesOf, planAt, releaseAt, slotAt, takeable, targetAt, toAsk, toAskFirst } = require("../out/drops.js");
const { byKey, cutsOf, drawnIn, gridAreas } = require("../out/layout.js");
const { keepsPanels, namesPanel } = require("../out/designer.js");

const text = fs.readFileSync(new URL("standin/Panels.xaml", import.meta.url), "utf8");
const [form, ...controls] = answer("show", { text, designerVersion: 5 }).controls;
const all = byKey(controls);
const [stack, wrap, dock] = ["#0", "#1", "#2"].map(key => all.get(key));
const [grid, frame] = ["grdFields", "fraOptions"].map(name => all.get(name));
const tool = className => answer("toolbox", { designerVersion: 5 }).classes.find(one => one.className === className);
const at = (x, y) => ({ x, y });
const nameOf = control => control?.control?.name || (control?.control ? `#${control.control.panel}` : control && "form");
const corners = boxes => boxes.map(({ left, top }) => [left, top]);

/** A drag of controls, held by the corner of the first. */
const dragOf = (...names) => heldBy(0, 0, ...names);

/** A drag held by a part of the first control: 0 is its left or top side, and 1 the other. */
function heldBy(across, down, ...names) {
    const dragged = takeable(names.map(name => all.get(name)), controls, all);
    const lead = dragged.indexOf(all.get(names[0]));
    const { left, top, width, height } = dragged[lead].bounds;
    return { form, controls, all, dragged, lead, from: at(left + across * width, top + down * height), starts: dragged.map(({ bounds }) => bounds) };
}

/** What the platform answered during a drag about containers. */
const answersTo = (drag, ...containers) => new Map(containers.map(container => [containerKey(container),
    answer("drop", { text, container: container.control, controls: drag.dragged.map(({ control }) => control), className: drag.tool?.className ?? null })]));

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

test("while the mouse stays in a slot, all but the dragged control is the same, one dot from the next slot included", () => {
    for (const [name, container, first, last] of [["cmdFree", stack, [177, 41], [311, 79]], ["cmdHelp", stack, [177, 41], [311, 79]], ["lblTitle", dock, [329, 389], [623, 415]]]) {
        const drag = dragOf(name);
        const answers = answersTo(drag, container);
        const [a, b] = [first, last].map(([x, y]) => plan(drag, answers, x, y));
        assert.ok(a.place.length === 1 && a.moves.length > 0, name);
        for (const part of ["into", "place", "moves", "backdrop", "cell"]) {
            assert.equal(a[part], b[part], `${name} ${part}`);
        }
    }
});

test("a control has one size over every container but the panel that stretches it", () => {
    const drag = heldBy(0.875, 0.5, "cmdWide");
    const answers = answersTo(drag, form, stack, wrap);
    assert.deepEqual([[238, 560], [300, 230], [200, 60], [400, 60]].map(([x, y]) => plan(drag, answers, x, y).carried[0].width), [224, 96, 96, 96]);
});

test("a panel's pieces are its controls and what is over it, and not what is inside them", () => {
    const over = { ...all.get("cmdFree"), control: { name: "cmdOver", index: null }, bounds: { left: 184, top: 64, width: 40, height: 16 } };
    const names = (drag, container) => piecesOf(drag, container).map(({ key, isDragged }) => key + (isDragged ? "*" : ""));
    assert.deepEqual(names({ controls: [...controls, over], all, dragged: [all.get("cmdOK")] }, stack), ["cmdOK*", "cmdCancel", "cmdHelp", "cmdOver"]);
    assert.deepEqual(names(dragOf("cmdFree"), all.get("#3")), ["#4", "cmdOuter"]);
    // what a dragged panel holds goes with it, and so does what a dragged frame over the panel holds.
    const [lid, inLid] = [["fraLid", null], ["cmdInLid", "fraLid"]].map(([name, parent]) => ({ ...over, control: { name, index: null }, parent: parent && { name: parent, index: null }, isContainer: !parent }));
    const lidded = [...controls, lid, inLid];
    assert.deepEqual(names({ controls: lidded, all: byKey(lidded), dragged: [lid] }, stack), ["cmdOK", "cmdCancel", "cmdHelp", "fraLid*"]);
    assert.deepEqual(names({ controls, all, dragged: [all.get("#4")] }, all.get("#3")), ["#4*", "cmdOuter"]);
});

test("a control in another length keeps its far edge, and nothing of it is scaled but the line that fills what it gains", () => {
    const drawn = cuts => cuts.map(({ from, size, to, drawn }) => [from, size, to, drawn]);
    assert.deepEqual(drawn(cutsOf(50, 50)), [[0, 50, 0, 50]]);
    assert.deepEqual(drawn(cutsOf(50, 30)), [[0, 26, 0, 26], [46, 4, 26, 4]]);
    assert.deepEqual(drawn(cutsOf(50, 70)), [[0, 46, 0, 46], [45, 1, 46, 20], [46, 4, 66, 4]]);
});

test("a container of too many controls has the place only", () => {
    const drag = dragOf("cmdFree");
    const answers = answersTo(drag, stack);
    const result = answers.get("#0/");
    answers.set("#0/", { ...result, slots: result.slots.map(slot => ({ ...slot, moves: [] })) });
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
    assert.deepEqual(cell, { left: 120, top: 248, width: 184, height: 80 });
    // the middle of a dock panel is no cell.
    assert.equal(plan(drag, answersTo(drag, dock), 461, 299).cell, undefined);
});

test("letting go sends the slot", () => {
    const drag = dragOf("cmdFree");
    const into = (container, x, y) => {
        const { action } = release(drag, answersTo(drag, container), x, y);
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

test("a control that leaves its panel has its own size in a free place, held by the same part of it, and the panel's again over the panel", () => {
    const inner = all.get("#4");
    // stretched to 224 by 24, and held near its right end.
    const drag = heldBy(0.875, 0.5, "cmdWide");
    const answers = answersTo(drag, form, inner);
    const [out] = plan(drag, answers, 300, 230).carried;
    assert.deepEqual(out, { left: 216, top: 216, width: 96, height: 24 });
    // it lands as it is shown.
    const { action, landing } = release(drag, answers, 300, 230);
    assert.deepEqual([action.kind, action.left, action.top, landing], ["move", 216, 216, [out]]);
    const back = plan(drag, answers, 238, 500);
    assert.deepEqual([back.carried[0].width, back.place[0].width], [224, 224]);
});

test("a control that leaves its panel keeps the size written for it", () => {
    const drag = heldBy(0.5, 0.5, "lblTitle");
    const [{ width, height }] = plan(drag, answersTo(drag, form), 100, 230).carried;
    assert.deepEqual([drag.starts[0].width, width, height], [296, 120, 32]);
});

test("two controls that leave a panel keep their distance, each in its own size", () => {
    const drag = heldBy(0.875, 0.5, "cmdWide", "cmdInner");
    const { carried } = plan(drag, answersTo(drag, form), 300, 230);
    assert.deepEqual(carried.map(({ left, top, width, height }) => [left, top, width, height]), [[216, 184, 96, 24], [216, 216, 96, 24]]);
});

test("the size out of the panel and the panel closed up are known before the mouse is out, and the size in each free place after", () => {
    const drag = heldBy(0.875, 0.5, "cmdWide");
    const askedFirst = (...names) => toAskFirst(dragOf(...names)).map(nameOf);
    assert.deepEqual(askedFirst("cmdWide"), ["fraNested", "#4"]);
    assert.deepEqual(askedFirst("cmdOK", "cmdRed", "cmdHelp"), ["form", "#0", "#1"]);
    // a DockPanel doesn't say how it closes up.
    assert.deepEqual(askedFirst("lblTitle"), ["form"]);
    assert.deepEqual(askedFirst("cmdFree"), []);
    assert.equal(plan(drag, answersTo(drag, all.get("fraNested")), 300, 230).carried[0].width, 96);
});

test("the panels that controls leave close up where the drag is out of them, and not where letting go changes nothing", () => {
    const drag = dragOf("cmdOK", "cmdRed");
    const answers = answersTo(drag, form, stack, wrap);
    const closed = (x, y) => leftBy(drag, answers, plan(drag, answers, x, y)).map(({ container, moves }) => [nameOf(container), moves.length]);
    // over the form, over each panel, where the other one closes up, over a frame, and outside.
    assert.deepEqual([[300, 230], [200, 60], [400, 100], [100, 100], [700, 5]].map(([x, y]) => closed(x, y)),
        [[["#0", 2], ["#1", 4]], [["#1", 4]], [["#0", 2]], [["#0", 2], ["#1", 4]], []]);
    const [{ moves }] = leftBy(drag, answers, plan(drag, answers, 300, 230));
    assert.deepEqual(moves.map(move => [nameOf(move), move.left, move.top]), [["cmdCancel", 184, 24], ["cmdHelp", 184, 64]]);
});

test("a panel stays as it is where the platform doesn't say how it closes up, or draws it in the one that makes room", () => {
    const closed = (drag, change = answer => answer) => {
        const answers = new Map([...answersTo(drag, form, stack)].map(([key, answer]) => [key, change(answer)]));
        return leftBy(drag, answers, plan(drag, answers, 300, 230)).length;
    };
    const change = more => answer => ({ ...answer, slots: answer.slots.map(slot => ({ ...slot, ...more })) });
    assert.equal(closed(dragOf("cmdOK")), 1);
    // no moves, as in a very full panel: only what was after the dragged controls would have any.
    assert.deepEqual([["cmdOK"], ["cmdOK", "cmdHelp"], ["cmdHelp"]].map(names => closed(dragOf(...names), change({ moves: [] }))), [0, 0, 1]);
    // the end of the panel doesn't show, and there is no picture of it without its controls.
    assert.equal(closed(dragOf("cmdOK"), answer => ({ ...answer, slots: answer.slots.slice(0, 2) })), 0);
    assert.equal(closed(dragOf("cmdOK"), answer => ({ ...answer, backdrop: null })), 0);
    const [inner, outer] = ["#4", "#3"].map(key => all.get(key));
    const drag = dragOf("cmdInner");
    const answers = answersTo(drag, inner, outer);
    assert.deepEqual(leftBy(drag, answers, plan(drag, answers, 560, 530)), []);
});

test("a new control goes to the slot with its class's own size", () => {
    const box = { left: 184, top: 60, width: 96, height: 32 };
    const drag = { form, controls, all, dragged: [], tool: tool("CommandButton"), starts: [box], lead: 0, from: at(184, 60) };
    const { action } = release(drag, answersTo(drag, stack), 184, 60);
    assert.deepEqual([action.kind, action.className, action.slot, action.width, action.height], ["add", "CommandButton", 1, null, null]);
});

test("a control drawn over panels is put in what is around them", () => {
    // in a panel of the form, in a frame, in a panel in a frame, and in a panel in that one.
    assert.deepEqual([[200, 180], [100, 100], [300, 560], [50, 540]].map(([x, y]) => nameOf(drawnIn(controls, all, at(x, y)))), [undefined, "fraOptions", "fraNested", "fraNested"]);
});

test("the grid's dots begin at the corner of each cell, and a panel that places its controls has none", () => {
    const origins = gridAreas(form, controls).map(({ origin }) => `${origin.x},${origin.y}`);
    assert.deepEqual(origins, ["0,0", "18,32", "24,248", "120,248", "24,328", "120,328", "328,152", "18,464"]);
});

test("a panel keeps its number through an action that writes values only", () => {
    const set = property => ({ kind: "set", controls: [stack.control], property, value: "8" });
    assert.deepEqual([set("Spacing"), set("Name"), { kind: "place", moves: [] }, { kind: "delete", controls: [] }].map(keepsPanels), [true, false, true, false]);
    assert.deepEqual([{ controls: [frame.control] }, { controls: [], container: stack.control }, { action: set("Spacing") }].map(namesPanel), [false, true, true]);
});
