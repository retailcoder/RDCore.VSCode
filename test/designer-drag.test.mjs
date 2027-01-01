// A drag into the panels of a form, with the real page and the real editor (support/designer.mjs) over the stand-in: node --test test/
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { test } from "node:test";
import { openDesigner } from "./support/designer.mjs";
import { answer } from "./standin/platform.mjs";

const text = fs.readFileSync(new URL("standin/Panels.xaml", import.meta.url), "utf8").replaceAll("\r\n", "\n");

// a platform that has no picture of a panel without its controls.
const withoutBackdrop = (method, request) => ({ ...answer(method, request), ...(method.endsWith("drop") ? { backdrop: null } : {}) });

/** The designer on the form with the four panels, and what a user sees and does there. */
async function open(answerOf = answer) {
    const designer = await openDesigner([], { version: 5, text, answer: answerOf });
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

const between = (names, first, last) => names.slice(names.indexOf(first), names.indexOf(last) + 1);

test("the container is outlined as the mouse enters it, before the platform answers, and the places show with the answer", async () => {
    const designer = await open(withoutBackdrop);
    designer.hold("drop");
    await designer.drag("cmdFree", [190, 60]);
    assert.deepEqual([designer.into(), designer.outlines(".landing"), designer.outlines(".making-room")], [[176, 16], [], []]);
    await designer.release("drop");
    assert.deepEqual([designer.outlines(".landing"), designer.outlines(".making-room")], [[[184, 64]], [[184, 104], [184, 144]]]);
    assert.deepEqual(designer.at("cmdFree"), [190, 60]);
});

test("the controls of a panel make room once for each slot, and go back as the mouse leaves", async () => {
    const designer = await open();
    await designer.drag("cmdFree", [190, 60]);
    const aside = () => ["cmdOK", "cmdCancel", "cmdHelp"].map(designer.aside);
    assert.deepEqual([aside(), designer.outlines(".making-room")], [[[0, 0], [0, 40], [0, 40]], []]);
    // nothing is written to them while the mouse stays in the slot.
    const { page } = designer;
    const pieces = page.all(".piece");
    let written = 0;
    for (const piece of pieces) {
        piece.style = new Proxy(piece.style, { set: (style, name, value) => (written++, (style[name] = value), true) });
    }
    for (let x = 190; x < 300; x += 10) {
        page.moveTo(x, 60);
    }
    await designer.settle();
    assert.equal(written, 0);
    page.moveTo(190, 100);
    assert.deepEqual(aside(), [[0, 0], [0, 0], [0, 40]]);
    page.moveTo(170, 230);
    assert.deepEqual(aside(), [[0, 0], [0, 0], [0, 0]]);
});

test("a control that moves in its panel leaves its place to the others, and has it again as the mouse leaves", async () => {
    const designer = await open();
    await designer.drag("cmdHelp", [190, 60]);
    assert.deepEqual(["cmdOK", "cmdCancel", "cmdHelp"].map(designer.aside), [[0, 0], [0, 40], null]);
    designer.page.moveTo(170, 230);
    assert.deepEqual(["cmdOK", "cmdCancel", "cmdHelp"].map(designer.aside), [[0, 0], [0, 0], [0, 0]]);
});

test("Escape puts the others back, and a panel that made room is gone once they are there", async () => {
    const designer = await open();
    await designer.drag("cmdFree", [190, 60]);
    const { page } = designer;
    const [room] = page.all(".room");
    let arrive;
    room.getAnimations = () => [{ finished: new Promise(resolve => (arrive = resolve)) }];
    await designer.key("Escape");
    assert.deepEqual([designer.aside("cmdCancel"), designer.at("cmdFree")], [[0, 0], [16, 152]]);
    arrive();
    await designer.settle();
    assert.equal(page.all(".room").length, 0);
});

test("the others stay where they made room until the new picture shows them there", async () => {
    const designer = await open();
    await designer.drag("cmdFree", [190, 60]);
    designer.hold("show");
    await designer.letGo();
    assert.deepEqual(designer.aside("cmdCancel"), [0, 40]);
    await designer.release("show");
    assert.deepEqual([designer.aside("cmdCancel"), designer.at("cmdCancel")], [undefined, [184, 104]]);
});

test("a late answer about a panel the mouse has left changes nothing of what shows", async () => {
    const designer = await open();
    designer.hold("drop");
    await designer.drag("cmdFree", [190, 60], [400, 100]);
    assert.deepEqual(designer.outlines(".landing"), []);
    await designer.release("drop");
    assert.deepEqual([designer.into(), designer.aside("cmdCancel")], [[328, 16], undefined]);
    assert.equal(designer.outlines(".landing").length, 1);
});

test("the panel's name is on its outline, before and after the answer", async () => {
    const designer = await open();
    designer.hold("drop");
    await designer.drag("cmdFree", [190, 60]);
    const name = () => designer.page.one(".into").textContent;
    assert.equal(name(), "(StackPanel: cmdOK, cmdCancel, …)");
    await designer.release("drop");
    assert.equal(name(), "(StackPanel: cmdOK, cmdCancel, …)");
    // the form has no name to say.
    designer.page.moveTo(170, 230);
    assert.equal(name(), "");
});

test("a container is asked about once in a drag, however often the mouse comes back", async () => {
    const designer = await open();
    await designer.drag("cmdFree", [190, 60], [190, 100], [400, 100], [190, 60], [5, 5], [190, 100]);
    assert.deepEqual(designer.requests("drop").map(({ container, controls }) => [container.panel, controls[0].name]), [[0, "cmdFree"], [1, "cmdFree"]]);
});

test("letting go puts the control in the slot, and it stays drawn there until the picture shows it", async () => {
    const designer = await open();
    await designer.drag("cmdFree", [190, 60]);
    designer.hold("show");
    await designer.letGo();
    assert.deepEqual(between(designer.order(), "cmdOK", "cmdHelp"), ["cmdOK", "cmdFree", "cmdCancel", "cmdHelp"]);
    assert.deepEqual([designer.at("cmdFree"), designer.outlines(".landing")], [[184, 64], [[184, 64]]]);
    await designer.release("show");
    assert.deepEqual([designer.at("cmdFree"), designer.at("cmdCancel"), designer.outlines(".landing")], [[184, 64], [184, 104], []]);
    assert.equal(designer.page.box("cmdFree").classList.contains("carried"), false);
});

test("what was dropped stays drawn until the browser shows the new picture", async () => {
    const designer = await open();
    await designer.drag("cmdFree", [190, 60]);
    let show;
    designer.page.one(".surface").querySelector("img").decode = () => new Promise(resolve => (show = resolve));
    await designer.letGo();
    assert.deepEqual([designer.at("cmdCancel"), designer.outlines(".landing")], [[184, 104], [[184, 64]]]);
    assert.equal(designer.page.box("cmdFree").classList.contains("carried"), true);
    show();
    await designer.settle();
    assert.deepEqual([designer.outlines(".landing"), designer.page.box("cmdFree").classList.contains("carried")], [[], false]);
});

test("letting go before the answer waits for it, and Escape gives it up", async () => {
    for (const isGivenUp of [false, true]) {
        const designer = await open();
        designer.hold("drop");
        await designer.drag("cmdFree", [190, 60]);
        await designer.letGo();
        assert.deepEqual([designer.requests("edit").length, designer.at("cmdFree")], [0, [190, 60]]);
        if (isGivenUp) {
            await designer.key("Escape");
            assert.deepEqual(designer.at("cmdFree"), [16, 152]);
        }
        await designer.release("drop");
        assert.equal(designer.text === text, isGivenUp);
        assert.deepEqual(designer.at("cmdFree"), isGivenUp ? [16, 152] : [184, 64]);
    }
});

test("Escape during a drag puts everything back", async () => {
    const designer = await open();
    await designer.drag("cmdFree", [190, 60]);
    await designer.key("Escape");
    assert.deepEqual([designer.at("cmdFree"), designer.outlines(".landing"), designer.into()], [[16, 152], [], undefined]);
    await designer.letGo();
    assert.equal(designer.text, text);
});

test("a drag whose release the page never heard of ends as the mouse comes back, and the next ones work", async () => {
    for (const comesBack of ["moves", "presses"]) {
        const designer = await open();
        const { page } = designer;
        await designer.drag("cmdFree", [190, 60]);
        if (comesBack === "moves") {
            page.moveTo(200, 100, { buttons: 0 });
            await designer.settle();
            assert.deepEqual([designer.at("cmdFree"), designer.into()], [[16, 152], undefined]);
        }
        await designer.drag("cmdOuter", [141, 259]);
        await designer.letGo();
        // the picture has it, and the next drag begins.
        assert.equal(page.box("cmdOuter").classList.contains("carried"), false, comesBack);
        assert.deepEqual([designer.at("cmdFree"), designer.at("cmdOuter")], [[16, 152], [144, 256]], comesBack);
        await designer.drag("cmdFree", [190, 60]);
        await designer.letGo();
        assert.deepEqual(between(designer.order(), "cmdOK", "cmdCancel"), ["cmdOK", "cmdFree", "cmdCancel"], comesBack);
    }
});

/** What the designer's bar says of a drag that has to wait. */
const waits = ({ page }) => [page.one(".waiting-text").textContent, page.one(".surface").classList.contains("waiting")];

test("a drag tried before the picture of the last drop says that it waits, and the next one works", async () => {
    const designer = await open();
    await designer.drag("cmdFree", [190, 60]);
    designer.hold("show");
    await designer.letGo();
    // nobody waits yet.
    assert.deepEqual(waits(designer), ["", false]);
    await designer.drag("cmdOuter", [141, 259]);
    await designer.letGo();
    assert.deepEqual([waits(designer), designer.at("cmdOuter")], [["waiting", true], [282, 480]]);
    await designer.release("show");
    assert.deepEqual(waits(designer), ["", false]);
    await designer.drag("cmdOuter", [141, 259]);
    await designer.letGo();
    assert.deepEqual(designer.at("cmdOuter"), [144, 256]);
});

test("a press while a drop waits for its slots says so, until Escape or the answer", async () => {
    for (const isGivenUp of [true, false]) {
        const designer = await open();
        designer.hold("drop");
        await designer.drag("cmdFree", [190, 60]);
        await designer.letGo();
        await designer.drag("cmdOuter", [141, 259]);
        await designer.letGo();
        assert.deepEqual(waits(designer), ["waiting", true]);
        await (isGivenUp ? designer.key("Escape") : designer.release("drop"));
        assert.deepEqual(waits(designer), ["", false]);
    }
});

test("a platform that ends before its answer gives the designer back, and the page says so", async () => {
    for (const lost of ["drop", "edit", "show"]) {
        let isLost = false;
        const designer = await open((method, request) => {
            if (isLost && method.endsWith(lost)) {
                throw new Error("the connection is closed");
            }
            return answer(method, request);
        });
        isLost = lost === "drop";
        designer.hold(lost);
        await designer.drag("cmdFree", [190, 60]);
        isLost = true;
        await designer.letGo();
        await designer.drag("cmdOuter", [141, 259]);
        await designer.letGo();
        assert.deepEqual(waits(designer), ["waiting", true], lost);
        await designer.release(lost);
        assert.deepEqual([waits(designer), designer.page.box("cmdFree").classList.contains("carried")], [["", false], false], lost);
        assert.match(designer.said(), /didn't answer|can't show|connection is closed/, lost);
        // the platform is back, with the text as it is.
        isLost = false;
        designer.text += "\n";
        await designer.settle();
        await designer.drag("cmdOuter", [141, 259]);
        await designer.letGo();
        assert.deepEqual(designer.at("cmdOuter"), [144, 256], lost);
    }
});

test("a text that changes ends the drag, and the drop that waited for its answer", async () => {
    for (const isLetGo of [false, true]) {
        const designer = await open();
        designer.hold("drop");
        await designer.drag("cmdFree", [190, 60]);
        if (isLetGo) {
            await designer.letGo();
        }
        const typed = text.replace("Caption=\"Free\"", "Caption=\"Typed\"");
        designer.text = typed;
        await designer.settle();
        assert.deepEqual([designer.at("cmdFree"), designer.into()], [[16, 152], undefined]);
        await designer.release("drop");
        if (!isLetGo) {
            await designer.letGo();
        }
        assert.equal(designer.text, typed);
    }
});

test("a text that changes while the platform makes the drop isn't dropped into: the slot was another text's", async () => {
    // in a panel without a name, and in one that has one.
    for (const point of [[190, 60], [141, 259]]) {
        const designer = await open();
        await designer.drag("cmdFree", point);
        designer.hold("edit");
        await designer.letGo();
        const typed = text.replace("Caption=\"Free\"", "Caption=\"Typed\"");
        designer.text = typed;
        await designer.release("edit");
        assert.deepEqual([designer.text, designer.requests("edit").length], [typed, 1]);
        assert.match(designer.said(), /changing at the same time/);
        assert.deepEqual(designer.at("cmdFree"), [16, 152]);
    }
});

test("a property still on its way to the text doesn't end a drag, and the platform is asked about the text that has it", async () => {
    const designer = await open();
    const { page } = designer;
    page.click(page.box("cmdFree"));
    await designer.settle();
    page.fill("Caption", "New");
    designer.hold("edit");
    await designer.drag("cmdFree", [190, 60]);
    assert.equal(designer.requests("drop").length, 0);
    await designer.release("edit");
    assert.match(designer.requests("drop")[0].text, /Caption="New"/);
    assert.deepEqual(designer.outlines(".landing"), [[184, 64]]);
    await designer.letGo();
    assert.deepEqual(between(designer.order(), "cmdOK", "cmdCancel"), ["cmdOK", "cmdFree", "cmdCancel"]);
});

test("a drag that begins while the last drop is on its way waits for its picture", async () => {
    const designer = await open();
    await designer.drag("cmdFree", [190, 60]);
    designer.hold("show");
    await designer.letGo();
    await designer.drag("cmdCancel", [400, 100]);
    assert.deepEqual(designer.at("cmdCancel"), [184, 104]);
    await designer.release("show");
    designer.page.moveTo(400, 101);
    await designer.settle();
    assert.equal(designer.requests("drop").at(-1).container.panel, 1);
    assert.deepEqual(designer.at("cmdCancel"), [400, 101]);
    await designer.letGo();
    // under the last line: after the others.
    assert.deepEqual(between(designer.order(), "cmdYellow", "cmdCancel"), ["cmdYellow", "cmdCancel"]);
});

// when the picture of a drop comes, for what the user does right after it.
const moments = ["before the press", "after the press", "after the first moves", "after the release", "never"];

/** Drops a control, and does something in three parts right after; the picture of the drop comes at a moment, or the platform refuses the drop. */
async function rightAfter(moment, [key, ...points], press, move, release) {
    let isRefused = false;
    const designer = await open((method, request) => {
        if (isRefused && method.endsWith("edit")) {
            isRefused = false;
            throw new Error("the form is busy");
        }
        return answer(method, request);
    });
    const { page } = designer;
    await designer.drag(key, ...points);
    isRefused = moment === "never";
    const held = isRefused ? "edit" : "show";
    designer.hold(held);
    await designer.letGo();
    const comes = async at => at === (moment === "never" ? 1 : moments.indexOf(moment)) && (await designer.release(held));
    for (const [at, part] of [() => {}, press, move, release].entries()) {
        part(page, designer);
        await designer.settle();
        await comes(at);
    }
    return designer;
}

const placeIn = (designer, name) => designer.text.match(new RegExp(`Name="${name}"[^>]*`))[0].match(/ (?:Left|Top|Width|Height)="\d+"/g)?.join("").trim();

/** Presses what the user sees of a control, ten pixels from its corner, and leaves it with its corner at a point. */
const grab = key => (page, { at }) => page.press(page.box(key), { clientX: at(key)[0] + 10, clientY: at(key)[1] + 10 });
const carryTo = (x, y) => page => (page.moveTo(x + 30, y + 30), page.moveTo(x + 10, y + 10));

for (const moment of moments) {
    test(`a drag right after a drop goes by where its control is then, with the picture ${moment}`, async () => {
        // the control that was dropped, and one that made room for it; into a panel, out of it, and where it is free in the same container.
        for (const [key, drop] of [
            ["cmdFree", ["cmdFree", [190, 60]]], ["cmdCancel", ["cmdFree", [190, 60]]], ["cmdOK", ["cmdOK", [24, 560]]], ["cmdHelp", ["cmdOK", [176, 210]]],
            ["cmdFree", ["cmdFree", [320, 430]]],
        ]) {
            let before;
            const designer = await rightAfter(moment, drop, (page, one) => (grab(key)(page, one), (before = one)), carryTo(40, 160), page => page.release());
            assert.ok(before);
            const isLate = moment === "after the release";
            if (isLate) {
                assert.equal(designer.requests("edit").length, 1, key);
            } else {
                assert.deepEqual(designer.at(key), [40, 160], key);
                assert.match(placeIn(designer, key), /Left="40" Top="160"/, key);
            }
            assert.deepEqual(waits(designer), ["", false]);
            assert.equal(designer.page.box(key).classList.contains("carried"), false);
        }
    });

    test(`a resize right after a drop goes by where its control is then, with the picture ${moment}`, async () => {
        const handle = (page, { at }) => page.press(page.one(".handle.se"), { clientX: at("cmdOK")[0] + 96, clientY: at("cmdOK")[1] + 32 });
        const to = page => (page.moveTo(150, 250), page.moveTo(160, 232));
        const designer = await rightAfter(moment, ["cmdOK", [40, 160]], handle, to, page => page.release());
        if (moment === "after the release") {
            assert.match(placeIn(designer, "cmdOK"), /Width="96" Height="32" Left="40" Top="160"/);
        } else if (moment === "never") {
            // it is in its panel still, which places it: its corner follows the mouse, and its size is all that is written.
            assert.match(placeIn(designer, "cmdOK"), /Width="\d+" Height="\d+"$/);
        } else {
            assert.match(placeIn(designer, "cmdOK"), /Width="120" Height="72" Left="40" Top="160"/);
        }
    });

    test(`controls dragged together right after they were dropped keep their distances, with the picture ${moment}`, async () => {
        const designer = await rightAfter("before the press", ["cmdHelp", [40, 160]], () => {}, () => {}, () => {});
        const { page } = designer;
        page.click(page.box("txtFree"));
        page.click(page.box("cmdFree"), { ctrlKey: true });
        await designer.settle();
        await designer.drag("cmdFree", [190, 60]);
        designer.hold("show");
        if (moment === "never") {
            designer.fail("show");
        }
        await designer.letGo();
        const comes = async at => (at === moments.indexOf(moment) || (moment === "never" && at === 1)) && (await designer.release("show"));
        const [free, other] = [designer.at("cmdFree"), designer.at("txtFree")];
        await comes(0);
        grab("cmdFree")(page, designer);
        await comes(1);
        carryTo(40, 480)(page);
        await designer.settle();
        await comes(2);
        const edits = designer.requests("edit").length;
        if (moment !== "after the release" && moment !== "never") {
            const [a, b] = [designer.at("cmdFree"), designer.at("txtFree")];
            assert.deepEqual([b[0] - a[0], b[1] - a[1]], [other[0] - free[0], other[1] - free[1]]);
        }
        page.release();
        await designer.settle();
        await comes(3);
        assert.equal(designer.requests("edit").length > edits, moment !== "after the release" && moment !== "never");
    });
}

test("an arrow key right after a drop waits for its picture, and goes by where the control is then", async () => {
    const designer = await open();
    const { page } = designer;
    const kinds = () => designer.requests("edit").map(({ action }) => action.kind);
    // out of a panel: it was placed, and is free.
    await designer.drag("cmdOK", [40, 160]);
    designer.hold("show");
    await designer.letGo();
    for (const init of [{}, { shiftKey: true }]) {
        await designer.key("ArrowRight", init);
        page.keyUp();
        await designer.settle();
    }
    assert.deepEqual([kinds(), waits(designer)], [["move"], ["waiting", true]]);
    await designer.release("show");
    await designer.key("ArrowRight");
    page.keyUp();
    await designer.settle();
    assert.match(placeIn(designer, "cmdOK"), /Left="48" Top="160"/);
    // into one: it was free, and is placed.
    await designer.drag("cmdOK", [190, 60]);
    designer.hold("show");
    await designer.letGo();
    await designer.key("ArrowDown");
    page.keyUp();
    await designer.settle();
    assert.deepEqual(kinds(), ["move", "place", "move"]);
    await designer.release("show");
    await designer.key("ArrowDown");
    assert.deepEqual(kinds(), ["move", "place", "move", "step"]);
});

test("right after a drop, a click selects the control that is seen there, and a rectangle or a tool waits for the picture", async () => {
    const designer = await open();
    const { page } = designer;
    await designer.drag("cmdFree", [190, 60]);
    designer.hold("show");
    await designer.letGo();
    assert.deepEqual(["cmdFree", "cmdCancel", "cmdHelp"].map(designer.at), [[184, 64], [184, 104], [184, 144]]);
    const edits = designer.requests("edit").length;
    page.click(page.box("cmdCancel"));
    await designer.settle();
    assert.equal(page.one("#control-list").value, "cmdCancel");
    page.click(page.all(".tool").find(tool => tool.dataset.className === "CommandButton"));
    page.click(page.one(".surface"), { clientX: 190, clientY: 100 });
    await designer.settle();
    assert.deepEqual([designer.requests("edit").length, waits(designer)], [edits, ["waiting", true]]);
    await designer.key("Escape");
    page.press(page.one(".surface"), { clientX: 180, clientY: 142 });
    page.moveTo(300, 170);
    await designer.settle();
    assert.equal(page.one(".rubber").hidden, true);
    await designer.release("show");
    page.moveTo(300, 171);
    await designer.letGo();
    assert.equal(page.one("#control-list").value, "cmdHelp");
});

test("a container that refuses says why beside the control, and once it is let go", async () => {
    const designer = await open();
    const { page } = designer;
    const line = page.all(".tool").find(tool => tool.dataset.className === "Line");
    page.press(line);
    page.moveTo(190, 60);
    await designer.settle();
    assert.deepEqual([page.one(".measure").hidden, page.document.body.classList.contains("refusing")], [false, true]);
    assert.match(page.one(".measure").textContent, /Line/);
    await designer.letGo();
    assert.deepEqual([designer.text, page.document.body.classList.contains("refusing"), page.one(".measure").hidden], [text, false, true]);
    assert.match(designer.said(), /Line/);
});

test("a tool dragged, or chosen and clicked, puts its control in the slot under the mouse; a double-click puts it last", async () => {
    for (const how of ["drag", "click", "double-click"]) {
        const designer = await open();
        const { page } = designer;
        const tool = page.all(".tool").find(tool => tool.dataset.className === "CommandButton");
        if (how === "drag") {
            page.press(tool);
            page.moveTo(190, 60);
        } else if (how === "click") {
            page.click(tool);
            page.press(page.one(".surface"), { clientX: 190, clientY: 60 });
            page.moveTo(191, 60);
        } else {
            page.click(page.box("cmdOK"));
            tool.fire("dblclick");
        }
        await designer.settle();
        if (how !== "double-click") {
            await designer.letGo();
        }
        assert.deepEqual(between(designer.order(), "cmdOK", "cmdRed"), how === "double-click"
            ? ["cmdOK", "cmdCancel", "cmdHelp", "CommandButton1", "cmdRed"] : ["cmdOK", "CommandButton1", "cmdCancel", "cmdHelp", "cmdRed"], how);
    }
});

/** Draws a button on the form, from a point to another. */
async function draw(designer, [clientX, clientY], to) {
    const { page } = designer;
    page.click(page.all(".tool").find(tool => tool.dataset.className === "CommandButton"));
    page.press(page.one(".surface"), { clientX, clientY });
    page.moveTo(...to);
    await designer.settle();
    assert.equal(designer.into(), undefined);
    await designer.letGo();
    assert.equal(designer.requests("drop").length, 0);
}

test("a control drawn over a panel is on top of it, where and as large as it was drawn, and a drag over the panel puts it in", async () => {
    const designer = await open();
    await draw(designer, [184, 64], [224, 80]);
    assert.match(designer.text, /^ {2}<CommandButton Name="CommandButton1"[^>]* Width="40" Height="16" Left="184" Top="64" \/>\n<\/Form>/m);
    await designer.drag("CommandButton1", [190, 70]);
    assert.deepEqual([designer.into(), designer.outlines(".landing")], [[176, 16], [[184, 64]]]);
    await designer.letGo();
    assert.deepEqual(between(designer.order(), "cmdOK", "cmdCancel"), ["cmdOK", "CommandButton1", "cmdCancel"]);
});

test("a control drawn over a panel in a panel in a frame is in the frame, and a drag puts it in the inner panel", async () => {
    const designer = await open();
    await draw(designer, [50, 520], [90, 544]);
    assert.match(designer.text, /^ {4}<CommandButton Name="CommandButton1"[^>]* Width="40" Height="24" Left="32" Top="56" \/>\n {2}<\/Frame>/m);
    await designer.drag("CommandButton1", [54, 530]);
    await designer.letGo();
    assert.deepEqual(between(designer.order(), "cmdInner", "cmdOuter"), ["cmdInner", "CommandButton1", "cmdWide", "cmdOuter"]);
});

test("a control dragged out of its panel is drawn in its own size, dropped so, and is the panel's size again on the way back", async () => {
    const designer = await open();
    const widthOf = () => Number.parseFloat(designer.page.box("cmdWide").style.width);
    await designer.drag("cmdWide", [60, 524], [300, 230]);
    assert.equal(widthOf(), 96);
    designer.page.moveTo(60, 524);
    await designer.settle();
    assert.equal(widthOf(), 224);
    designer.page.moveTo(300, 230);
    await designer.letGo();
    assert.deepEqual([widthOf(), designer.at("cmdWide")], [96, [304, 232]]);
    assert.match(designer.text, /^ {2}<CommandButton Name="cmdWide"[^>]* Height="24" Left="304" Top="232" \/>$/m);
});

test("an arrow key steps a control its panel places, and moves one that is free", async () => {
    const designer = await open();
    const { page } = designer;
    page.click(page.box("cmdOK"));
    await designer.key("ArrowDown");
    assert.deepEqual(between(designer.order(), "cmdCancel", "cmdHelp"), ["cmdCancel", "cmdOK", "cmdHelp"]);
    page.click(page.box("cmdFree"));
    await designer.key("ArrowDown");
    page.keyUp();
    await designer.settle();
    assert.deepEqual(designer.requests("edit").map(({ action }) => action.kind), ["step", "place"]);
});

test("each arrow key steps to the side it points to, as the platform names it", async () => {
    for (const [key, side, order] of [
        ["ArrowUp", "top", ["cmdCancel", "cmdOK", "cmdHelp"]], ["ArrowDown", "bottom", ["cmdOK", "cmdHelp", "cmdCancel"]],
        ["ArrowLeft", "left", ["cmdCancel", "cmdOK", "cmdHelp"]], ["ArrowRight", "right", ["cmdOK", "cmdHelp", "cmdCancel"]],
    ]) {
        const designer = await open();
        designer.page.click(designer.page.box("cmdCancel"));
        await designer.key(key);
        assert.deepEqual(designer.requests("edit").map(({ action }) => action.direction), [side]);
        assert.deepEqual(designer.order().filter(name => order.includes(name)), order, key);
    }
});

test("a key held down steps on once the picture shows the last step", async () => {
    const designer = await open();
    designer.page.click(designer.page.box("cmdOK"));
    designer.hold("show");
    await designer.key("ArrowDown");
    await designer.key("ArrowDown", { repeat: true });
    assert.equal(designer.requests("edit").length, 1);
    await designer.release("show");
    await designer.key("ArrowDown", { repeat: true });
    assert.equal(designer.requests("edit").length, 2);
});

test("a panel without a name is in the list by its label, takes the mouse on its edges, and Alt+Up selects it", async () => {
    const designer = await open();
    const { page } = designer;
    const list = page.one("#control-list");
    const label = "(StackPanel: cmdOK, cmdCancel, …)";
    assert.equal(list.options.map(option => option.textContent.trim()).includes(label), true);
    page.click(page.box("#0").querySelector(".edge"));
    assert.equal(list.value, "#0");
    page.click(page.box("cmdOK"));
    await designer.key("ArrowUp", { altKey: true });
    assert.equal(list.value, "#0");
    await designer.key("ArrowUp", { altKey: true });
    assert.equal(list.value, "");
    assert.equal(designer.text, text);
});

test("a panel selected by its number stays selected as its properties are set, and not once the text changes otherwise", async () => {
    const designer = await open();
    const { page } = designer;
    page.click(page.box("#1").querySelector(".edge"));
    await designer.settle();
    page.fill("Spacing", "4");
    await designer.key("Enter");
    assert.match(designer.text, /<WrapPanel [^>]*Spacing="4"/);
    assert.equal(page.one("#control-list").value, "#1");
    // the first panel goes: the number is another panel's.
    designer.text = designer.text.replace(/ {2}<StackPanel[\s\S]*?<\/StackPanel>\n/, "");
    await designer.settle();
    assert.equal(page.one("#control-list").value, "");
});

test("a panel's first name is a property of it, as the code has nothing to rename", async () => {
    const designer = await open();
    const { page } = designer;
    page.click(page.box("#0").querySelector(".edge"));
    await designer.settle();
    page.fill("Name", "stkButtons");
    await designer.key("Enter");
    assert.match(designer.text, /<StackPanel [^>]*Name="stkButtons"/);
    assert.equal(designer.requests("rename").length, 0);
    assert.equal(page.one("#control-list").value, "stkButtons");
});

test("a docked control has the handle of its inner side only", async () => {
    const { page } = await open();
    const handles = () => page.all(".handle").filter(handle => !handle.hidden).map(handle => handle.dataset.handle);
    page.click(page.box("lblTitle"));
    assert.deepEqual(handles(), ["s"]);
    page.click(page.box("cmdMiddle"));
    assert.equal(handles().length, 8);
});
