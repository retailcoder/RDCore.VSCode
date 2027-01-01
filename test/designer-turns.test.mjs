// What the user does in the designer is done in its order, whatever waits for a picture: with the real page and the real editor. Each row does one thing
// after another with the answers held, and ends as it does when each answer comes at once: node --test test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { answer } from "./standin/platform.mjs";
import { button, openDesigner } from "./support/designer.mjs";
import { open, placeIn, waits } from "./support/panels.mjs";

const boxOf = (page, name) => page.all(".box").find(box => box.getAttribute("title").startsWith(`${name},`));
const select = (page, name) => page.click(boxOf(page, name));
const leftOf = ({ style }) => Number.parseFloat(style.left);
const edits = ({ asked }) => asked.filter(({ method }) => method === "edit").map(({ action }) => action);
const said = ({ page }) => (page.one(".problem").hidden ? null : page.one(".problem").textContent);

const tap = async ({ page, settle }, key = "ArrowRight", init = {}) => {
    page.key(key, init);
    page.keyUp();
    await settle();
};
/** Drags a control by its corner, from where it is seen, to a place. */
const drag = (name, x, y) => async ({ page, settle }) => {
    const box = boxOf(page, name);
    page.press(box, { clientX: Number.parseFloat(box.style.left), clientY: Number.parseFloat(box.style.top) });
    page.moveTo(x, y);
    page.release();
    await settle();
};
const enter = (property, value) => async ({ page, settle }) => {
    page.fill(property, value);
    page.key("Enter");
    await settle();
};

const actions = {
    "taps of an arrow key": async designer => {
        for (let at = 0; at < 3; at++) {
            await tap(designer, "ArrowDown");
        }
    },
    "a drag": designer => drag(designer.current, ...designer.spots.shift())(designer),
    "a tool dropped": async ({ page, settle }) => {
        page.press(page.one(".tool"));
        page.moveTo(200, 200);
        page.release();
        await settle();
    },
    "Delete": async ({ page, settle }) => {
        page.key("Delete");
        await settle();
    },
    "a rename": enter("Name", "cmdNew"),
    "a typed value": enter("Top", "200"),
};

/** A form whose first control is selected and dragged, with some answers held from then on. */
async function openDragged(held) {
    const designer = await openDesigner([button("cmdOK", 8), button("cmdTwo", 40)]);
    const { page } = designer;
    page.one(".canvas").getBoundingClientRect = () => ({ left: 0, top: 0, right: 400, bottom: 300 });
    Object.assign(designer, { current: "cmdOK", spots: [[56, 72], [104, 120]] });
    select(page, "cmdOK");
    await designer.settle();
    designer.hold(...held);
    await drag("cmdOK", 24, 32)(designer);
    return designer;
}

// the platform of these tests is asked for the properties of a control just deleted, and fails.
const isFine = sentence => sentence === null || sentence.includes("no cmd");

/** That form once the user has done one thing with it and then another, with some answers held until then. */
async function formAfter(first, next, held) {
    const designer = await openDragged(held);
    const { page } = designer;
    await actions[first](designer);
    // the control may have gone, or have another name on its box once the picture is there.
    designer.current = first === "Delete" ? "cmdTwo" : boxOf(page, "cmdNew") ? "cmdNew" : "cmdOK";
    select(page, designer.current);
    await designer.settle();
    await actions[next](designer);
    await designer.release(...held);
    assert.deepEqual([waits(designer), isFine(said(designer))], [["", false], true], `${first}, ${next}, ${held}: ${said(designer)}`);
    return designer.form();
}

for (const first of Object.keys(actions)) {
    test(`${first}, and then something else before the picture: each is done in its turn`, async () => {
        for (const next of Object.keys(actions).filter(next => next !== "a rename" || first !== "a rename")) {
            const expected = await formAfter(first, next, []);
            for (const held of [["show"], ["edit", "show"]]) {
                assert.deepEqual(await formAfter(first, next, held), expected, `${next}, ${held}`);
            }
        }
    });
}

test("Ctrl+Z before the picture takes back what waits, and not what came before it", async () => {
    // a value and a rename wait for what is before them only: for a drag that itself waits.
    for (const [first, before] of Object.keys(actions).map(first => [first, ["a rename", "a typed value"].includes(first)])) {
        for (const held of [["show"], ["edit", "show"]]) {
            const designer = await openDragged(held);
            const { page } = designer;
            if (before) {
                await drag("cmdOK", 40, 32)(designer);
            }
            await actions[first](designer);
            await designer.undo();
            await designer.release(...held);
            const { name, left, top } = designer.control("cmdOK");
            assert.deepEqual([name, left, top], before ? ["cmdOK", 40, 32] : ["cmdOK", 24, 32], `${first}, ${held}`);
            assert.deepEqual([page.field("Name").value, page.field("Top").value, said(designer)], ["cmdOK", "32", null], `${first}, ${held}`);
            assert.equal(designer.form().controls.length, 2);
        }
    }
});

test("taps that wait move the box at once, and are one change of the text", async () => {
    const designer = await open();
    const { page } = designer;
    page.click(page.box("cmdFree"));
    designer.hold("show");
    const seen = [];
    for (let at = 0; at < 6; at++) {
        await tap(designer);
        seen.push([designer.at("cmdFree")[0], leftOf(page.one(".handles")), waits(designer)[0]]);
    }
    assert.deepEqual(seen, [24, 32, 40, 48, 56, 64].map(left => [left, left, ""]));
    assert.equal(edits(designer).length, 1);
    await designer.release("show");
    assert.deepEqual([edits(designer).length, designer.at("cmdFree")], [2, [64, 152]]);
    assert.equal(placeIn(designer, "cmdFree"), "Left=\"64\" Top=\"152\" Width=\"96\" Height=\"32\"");
    // the five that waited are one step to undo.
    await designer.undo();
    assert.deepEqual(designer.at("cmdFree"), [24, 152]);
});

test("taps are added up only for one selection, and only moves with moves or sizes with sizes", async () => {
    for (const [then, count, place] of [
        [designer => tap(designer, "ArrowDown"), 2, "Left=\"32\" Top=\"160\" Width=\"96\" Height=\"32\""],
        [designer => tap(designer, "ArrowRight", { ctrlKey: true }), 2, "Left=\"33\" Top=\"152\" Width=\"96\" Height=\"32\""],
        [designer => tap(designer, "ArrowRight", { shiftKey: true }), 3, "Left=\"32\" Top=\"152\" Width=\"104\" Height=\"32\""],
        [async designer => {
            designer.page.click(designer.page.box("txtFree"));
            await tap(designer);
        }, 3, "Left=\"32\" Top=\"152\" Width=\"96\" Height=\"32\""],
    ]) {
        const designer = await open();
        designer.page.click(designer.page.box("cmdFree"));
        designer.hold("show");
        await tap(designer);
        await tap(designer);
        await then(designer);
        const at = designer.at("cmdFree");
        await designer.release("show");
        assert.deepEqual([edits(designer).length, placeIn(designer, "cmdFree"), designer.at("cmdFree")], [count, place, at]);
    }
});

test("taps with their picture there are one change each, and a key held down is one change", async () => {
    const designer = await open();
    designer.page.click(designer.page.box("cmdFree"));
    await tap(designer);
    await tap(designer);
    for (let at = 0; at < 3; at++) {
        await designer.key("ArrowRight", { repeat: at > 0 });
    }
    assert.deepEqual([edits(designer).length, designer.at("cmdFree")], [2, [56, 152]]);
    designer.page.keyUp();
    await designer.settle();
    assert.deepEqual([edits(designer).length, placeIn(designer, "cmdFree")], [3, "Left=\"56\" Top=\"152\" Width=\"96\" Height=\"32\""]);
});

test("taps in a panel that wait are all done on the next picture, and one a picture for a panel without a name", async () => {
    const designer = await open();
    const { page } = designer;
    page.click(page.box("cmdOK"));
    designer.hold("show");
    for (const key of ["ArrowDown", "ArrowDown", "ArrowUp"]) {
        await tap(designer, key);
    }
    assert.deepEqual([edits(designer).length, waits(designer)], [1, ["waiting", true]]);
    await designer.release("show");
    assert.deepEqual(edits(designer).map(({ direction }) => direction), ["bottom", "bottom", "top"]);
    assert.deepEqual(designer.order().filter(name => ["cmdOK", "cmdCancel", "cmdHelp"].includes(name)), ["cmdCancel", "cmdOK", "cmdHelp"]);

    // the panel that holds cmdInner.
    page.click(page.box("cmdInner"));
    await designer.key("ArrowUp", { altKey: true });
    designer.hold("show");
    for (const key of ["ArrowRight", "ArrowLeft", "ArrowRight"]) {
        await tap(designer, key);
    }
    await designer.release("show");
    assert.deepEqual([edits(designer).length, designer.said()], [6, null]);
    assert.ok(designer.order().indexOf("cmdOuter") < designer.order().indexOf("cmdInner"));
});

test("what is done to a control just deleted says nothing, and does nothing", async () => {
    for (const next of [actions.Delete, tap, drag("cmdOK", 48, 64)]) {
        const designer = await openDesigner([button("cmdOK", 8), button("cmdTwo", 40)]);
        select(designer.page, "cmdOK");
        await designer.settle();
        designer.hold("show");
        await actions.Delete(designer);
        await next(designer);
        await designer.release("show");
        assert.ok(isFine(said(designer)), said(designer));
        assert.deepEqual([designer.form().controls.map(({ name }) => name), edits(designer).length], [["cmdTwo"], 1]);
    }
});

test("the code of an event and the box of a new name wait for what was done before", async () => {
    const designer = await openDesigner([button("cmdOK", 8)]);
    const { page, asked, boxes } = designer;
    select(page, "cmdOK");
    await designer.settle();
    designer.hold("show");
    await drag("cmdOK", 16, 24)(designer);
    await drag("cmdOK", 32, 48)(designer);
    page.key("Enter");
    page.key("F2");
    await designer.settle();
    assert.deepEqual([asked.some(({ method }) => method === "handler"), boxes.length], [false, 0]);
    await designer.release("show");
    assert.deepEqual(asked.map(({ method }) => method).filter(method => ["edit", "handler"].includes(method)), ["edit", "edit", "handler"]);
    assert.equal(boxes.length, 1);
});

test("with nothing waiting, a value is set before the picture is there, and Ctrl+Z is VS Code's", async () => {
    const designer = await openDesigner([button("cmdOK", 8)]);
    select(designer.page, "cmdOK");
    await designer.settle();
    designer.hold("show");
    await drag("cmdOK", 24, 32)(designer);
    await enter("Top", "200")(designer);
    assert.equal(designer.control("cmdOK").top, 200);
    await designer.undo();
    assert.equal(designer.control("cmdOK").top, 32);
});

test("when no picture comes, a value typed after a drag that waits is set all the same", async () => {
    let fails = false;
    const designer = await open((method, request) => {
        if (fails && method.endsWith("show")) {
            throw new Error("busy");
        }
        return answer(method, request);
    });
    designer.page.click(designer.page.box("cmdFree"));
    await designer.settle();
    designer.hold("show");
    fails = true;
    await drag("cmdFree", 40, 200)(designer);
    await drag("cmdFree", 48, 432)(designer);
    await enter("Width", "200")(designer);
    assert.doesNotMatch(placeIn(designer, "cmdFree"), /Width="200"/);
    await designer.release("show");
    assert.match(placeIn(designer, "cmdFree"), /Width="200"/);
    assert.equal(edits(designer).length, 2);
});

test("a drag let go before its turn captures no pointer, which a browser refuses for a finger that is up", async () => {
    const designer = await open();
    designer.hold("show");
    await drag("cmdFree", 40, 200)(designer);
    await drag("cmdFree", 48, 432)(designer);
    await designer.release("show");
    assert.equal(edits(designer).length, 2);
    await tap(designer);
    assert.equal(edits(designer).length, 3);
});

test("a change that can't be sent is said, and the next picture shows all the same", async () => {
    const value = (name, text) => async ({ page, settle }) => {
        page.fill(name, text);
        page.key("Enter");
        await settle();
    };
    const drop = async designer => {
        await designer.drag("cmdFree", [190, 60]);
        await designer.letGo();
    };
    // let go before the platform says where it goes: it is sent once it does.
    const heldDrop = async designer => {
        designer.hold("drop");
        await drop(designer);
        await designer.release("drop");
    };
    for (const [what, type, act] of [["a tap", "edit", tap], ["a value", "edit", value("Width", "120")], ["a drop", "edit", drop], ["a held drop", "edit", heldDrop], ["a rename", "rename", value("Name", "cmdNew")]]) {
        const designer = await open();
        const { page } = designer;
        page.click(page.box("cmdFree"));
        await designer.settle();
        page.breakPost(type);
        await act(designer);
        assert.deepEqual([designer.said(), edits(designer).length, page.all(".carried").length, designer.at("cmdFree")], ["actionFailed", 0, 0, [16, 152]], what);
        designer.text = designer.text.replace('Left="16" Top="152"', 'Left="24" Top="160"');
        await designer.settle();
        assert.deepEqual(designer.at("cmdFree"), [24, 160], what);
    }
});

test("an action that fails in the page is said, and what comes after it is done", async () => {
    const designer = await open();
    const { page } = designer;
    page.document.body.setPointerCapture = () => {
        throw new Error("boom");
    };
    // a browser reports what a listener throws, and goes on.
    await designer.drag("cmdFree", [40, 200]).catch(() => {});
    const sentence = designer.said();
    await designer.letGo();
    await tap(designer);
    assert.deepEqual([sentence, edits(designer).length], ["actionFailed", 2]);
});
