// What the user does while the picture isn't that of the form's text: it waits for the right picture, and the text ends as if they had waited. With the
// real page and the real editor over the stand-in (support/panels.mjs): node --test test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { answer } from "./standin/platform.mjs";
import { open, placeIn, text, waits } from "./support/panels.mjs";

const Spots = { drag: [40, 200], tool: [170, 230], handle: [330, 260] };
const sizeOf = ({ style }) => [Number.parseFloat(style.width), Number.parseFloat(style.height)];
const select = key => ({ page }) => page.click(page.box(key));
const dragTo = (key, point) => async designer => {
    await designer.drag(key, point);
    await designer.letGo();
};
const typeIn = (name, value) => async designer => {
    designer.page.fill(name, value);
    await designer.key("Enter");
};
/** A value that what the user does next enters, by leaving its field; it ends as one entered before. */
const typed = (name, value) => ({ does: ({ page }) => page.fill(name, value), asIf: typeIn(name, value) });
const arrow = (key, init) => async designer => {
    await select("cmdFree")(designer);
    await designer.key(key, init);
    designer.page.keyUp();
};
const resize = async ({ page, at, letGo }) => {
    const [[x, y], [width, height]] = [at("cmdFree"), sizeOf(page.box("cmdFree"))];
    page.press(page.one(".handle.se"), { clientX: x + width, clientY: y + height });
    page.moveTo(...Spots.handle);
    await letGo();
};
const dropTool = async ({ page, letGo }) => {
    page.press(page.all(".tool").find(tool => tool.dataset.className === "CommandButton"));
    page.moveTo(...Spots.tool);
    await letGo();
};
const pressDelete = ({ page }) => page.click(page.one(".toolbar").querySelector("button"));
const writes = change => designer => void (designer.text = change(designer.text));

// what changes the text, and what comes before it, on its own picture.
const changes = {
    "a value entered": { does: typeIn("Left", "200") },
    "a value typed and not entered": typed("Width", "200"),
    "a move": { does: dragTo("cmdFree", Spots.drag) },
    "an arrow key": { does: arrow("ArrowDown") },
    "a tool dropped": { does: dropTool },
    "an Undo": { before: dragTo("cmdFree", [320, 430]), does: writes(() => text) },
    "a Redo": { does: writes(() => text.replace("Left=\"16\" Top=\"152\"", "Left=\"320\" Top=\"432\"")) },
    "typing in the XAML": { does: writes(was => was.replace("Left=\"16\" Top=\"152\" Width=\"96\"", "Left=\"104\" Top=\"160\" Width=\"64\"")) },
    "a drop into a panel": { does: dragTo("cmdFree", [190, 60]), versions: [5] },
};

// what the user does next. A typed value and a handle are those of the control that is seen selected.
const nexts = {
    "a drag": dragTo("cmdFree", [48, 432]),
    "an arrow key": arrow("ArrowRight"),
    "a resize": resize,
    "a property": typeIn("Height", "64"),
    "an Undo and an arrow key": async designer => {
        await writes(() => text)(designer);
        await arrow("ArrowRight")(designer);
    },
    "Delete": pressDelete,
    "a tool": dropTool,
};
const ofTheSeen = ["a resize", "a property"];
// what can't be compared: after a tool, those go to another control, and a value that isn't entered has nothing to undo yet.
const isLeftOut = (change, next) => (change === "a tool dropped" && ofTheSeen.includes(next)) || (change === "a value typed and not entered" && next.startsWith("an Undo"));

/** The text once the user has done one thing after the other: the answers held come after the second, or nothing is held. */
async function textAfter(version, { before, does, asIf = does }, next, held, isOn) {
    const designer = await open(answer, version);
    await select("cmdFree")(designer);
    await designer.settle();
    await before?.(designer);
    await designer.settle();
    designer.hold(...held);
    await (held.length > 0 ? does : asIf)(designer);
    await designer.settle();
    const between = designer.text;
    await next(designer);
    await designer.settle();
    await designer.release(...held);
    assert.deepEqual(waits(designer), ["", false], isOn);
    return { between, after: designer.text, said: designer.said() };
}

for (const version of [3, 5]) {
    for (const [change, one] of Object.entries(changes).filter(([, { versions }]) => versions?.includes(version) ?? true)) {
        test(`what is done right after ${change} ends as with its picture there, on a platform of version ${version}`, async () => {
            for (const [name, next] of Object.entries(nexts).filter(([name]) => !isLeftOut(change, name))) {
                const expected = await textAfter(version, one, next, [], name);
                assert.notEqual(expected.after, expected.between, name);
                // an Undo while an edit is on its way is of the text before it.
                for (const held of [["show"], ...(name.startsWith("an Undo") ? [] : [["edit", "show"]])]) {
                    const { after, said } = await textAfter(version, one, next, held, name);
                    assert.equal(after, expected.after, `${name}, ${held}`);
                    // the stand-in is asked for the properties of the control just deleted, and says that it has none.
                    assert.ok(said === null || said === expected.said, said);
                }
            }
        });
    }
}

// the same, where a panel places the controls.
for (const [name, change, next] of [
    ["a height typed in a stack, and the next control dragged in it", { before: select("cmdOK"), ...typed("Height", "80") }, dragTo("cmdCancel", [190, 70])],
    ["a width typed in a stack, and the control dragged out of it", { before: select("cmdOK"), ...typed("Width", "40") }, dragTo("cmdOK", Spots.drag)],
    ["a drop into a panel undone, and the control dragged into another", { before: dragTo("cmdFree", [190, 60]), does: writes(() => text) }, dragTo("cmdFree", [400, 100])],
    ["a drop out of a panel undone, and the control dragged out again", { before: dragTo("cmdOK", [40, 160]), does: writes(() => text) }, dragTo("cmdOK", Spots.drag)],
    ["a height typed, and the control dragged straight down", { before: select("cmdFree"), ...typed("Height", "64") }, dragTo("cmdFree", [46, 490])],
]) {
    test(`${name}: it ends as with the picture there`, async () => {
        const expected = await textAfter(5, change, next, []);
        assert.notEqual(expected.after, text);
        assert.equal((await textAfter(5, change, next, ["show"])).after, expected.after);
    });
}

test("a typed width stays as the control is dragged at once, and a drop undone is undone", async () => {
    const designer = await open();
    await select("cmdFree")(designer);
    await designer.settle();
    designer.page.fill("Width", "200");
    designer.hold("show");
    await dragTo("cmdFree", Spots.drag)(designer);
    await designer.release("show");
    assert.equal(placeIn(designer, "cmdFree"), "Left=\"40\" Top=\"200\" Width=\"200\" Height=\"32\"");
    designer.hold("show");
    designer.text = text;
    await arrow("ArrowRight")(designer);
    await designer.release("show");
    assert.equal(placeIn(designer, "cmdFree"), "Left=\"24\" Top=\"152\" Width=\"96\" Height=\"32\"");
});

test("several actions wait in their order, each for the picture of the one before", async () => {
    const designer = await open();
    designer.hold("show");
    await dragTo("cmdFree", [190, 60])(designer);
    await dragTo("cmdOK", Spots.drag)(designer);
    await dragTo("cmdHelp", [40, 160])(designer);
    await pressDelete(designer);
    assert.equal(designer.requests("edit").length, 1);
    await designer.release("show");
    assert.deepEqual(designer.requests("edit").map(({ action }) => action.kind), ["move", "move", "move", "delete"]);
    assert.match(placeIn(designer, "cmdOK"), /Left="40" Top="200"/);
    assert.deepEqual(["cmdFree", "cmdHelp"].map(name => designer.order().includes(name)), [true, false]);
});

/** A platform whose next requests of a kind fail, as many as a test says. */
function failing(how) {
    const platform = { left: 0, kind: "show" };
    platform.answer = (method, request) => {
        if (method.endsWith(platform.kind) && platform.left > 0) {
            platform.left--;
            throw Object.assign(new Error("busy"), how === "is overtaken" ? { code: -32801 } : {});
        }
        return answer(method, request);
    };
    return platform;
}

for (const how of ["fails", "is overtaken"]) {
    test(`the picture of a drop ${how} once: it is asked for again, and a drag, a resize and an arrow key work`, async () => {
        const platform = failing(how);
        const designer = await open(platform.answer);
        await designer.drag("cmdOK", Spots.drag);
        platform.left = 1;
        await designer.letGo();
        assert.deepEqual([designer.at("cmdOK"), designer.said()], [Spots.drag, null]);
        for (const next of [dragTo("cmdOuter", [141, 259]), resize, arrow("ArrowRight")]) {
            const was = designer.text;
            await next(designer);
            await designer.settle();
            assert.notEqual(designer.text, was);
        }
    });

    test(`no picture ${how === "fails" ? "comes" : "is the latest"}: the platform is left alone after a few tries, the user is told why, and their next action asks it again`, async () => {
        const platform = failing(how);
        const designer = await open(platform.answer);
        const asked = () => designer.requests("show").length;
        platform.left = Infinity;
        await dragTo("cmdFree", [190, 60])(designer);
        const tries = asked();
        assert.ok(designer.said());
        await designer.settle();
        assert.equal(asked(), tries);
        // what the user does is given up, with the reason, and asks no more than the drop did.
        await dragTo("cmdOuter", [141, 259])(designer);
        assert.ok(designer.said());
        assert.ok(asked() > tries && asked() < 2 * tries);
        assert.deepEqual([designer.requests("edit").length, waits(designer)], [1, ["", false]]);
        platform.left = 0;
        await dragTo("cmdOuter", [141, 259])(designer);
        assert.deepEqual([designer.at("cmdOuter"), designer.said()], [[144, 256], null]);
    });
}

test("another request that fails while a drop is on its way begins no drag on the old picture", async () => {
    const platform = failing("fails");
    platform.kind = "properties";
    const designer = await open(platform.answer);
    designer.hold("edit");
    await dragTo("cmdFree", [190, 60])(designer);
    platform.left = 1;
    await select("cmdOuter")(designer);
    await designer.settle();
    await designer.drag("cmdHelp", Spots.drag);
    assert.deepEqual([designer.at("cmdFree"), designer.at("cmdHelp"), waits(designer)], [[184, 64], [184, 144], ["waiting", true]]);
    await designer.release("edit");
    assert.deepEqual(designer.at("cmdHelp"), Spots.drag);
    await designer.letGo();
    assert.match(placeIn(designer, "cmdHelp"), /Left="40" Top="200"/);
});

test("what waits is done before the user leaves for the code", async () => {
    const designer = await open();
    designer.hold("show");
    await dragTo("cmdFree", Spots.drag)(designer);
    await dragTo("cmdFree", [48, 432])(designer);
    await designer.run("rdcore.designer.viewCode");
    assert.equal(designer.shown.length, 0);
    await designer.release("show");
    assert.match(placeIn(designer, "cmdFree"), /Left="48" Top="432"/);
    assert.equal(designer.shown.length, 1);
});

test("a control that the text has no more is said to be gone, by a drag and by Delete", async () => {
    for (const next of [dragTo("cmdFree", Spots.drag), pressDelete]) {
        // the properties of the control that is gone aren't answered with a problem, so that what is said is the designer's own.
        const designer = await open((method, request) => (method.endsWith("properties") && !request.text.includes("cmdFree") ? { properties: [], problem: null } : answer(method, request)));
        await select("cmdFree")(designer);
        await designer.settle();
        designer.hold("show");
        const without = text.replace(/ {2}<CommandButton Name="cmdFree".*\n/, "");
        designer.text = without;
        await next(designer);
        await designer.release("show");
        assert.deepEqual([designer.text, designer.said(), waits(designer)], [without, "textChanged", ["", false]]);
    }
});

test("an arrow key held down as the text changes moves the control on from where the text has it then", async () => {
    const designer = await open();
    await select("cmdFree")(designer);
    await designer.key("ArrowRight");
    designer.text = text.replace("Left=\"16\" Top=\"152\"", "Left=\"104\" Top=\"160\"");
    await designer.settle();
    assert.deepEqual(designer.at("cmdFree"), [112, 160]);
    designer.page.keyUp();
    await designer.settle();
    assert.deepEqual([placeIn(designer, "cmdFree"), designer.said()], ["Left=\"112\" Top=\"160\" Width=\"96\" Height=\"32\"", null]);
});

test("a picture overtaken by each of several changes of the text is no failure: a drag waits for the one of the last", async () => {
    let changes = 0;
    const designer = await open((method, request) => {
        if (method.endsWith("show") && changes > 0) {
            changes--;
            designer.text = designer.text.replace(/Caption="Free\d*"/, `Caption="Free${changes}"`);
            throw Object.assign(new Error("overtaken"), { code: -32801 });
        }
        return answer(method, request);
    });
    changes = 4;
    designer.hold("show");
    designer.text = text.replace("Top=\"152\"", "Top=\"160\"");
    await dragTo("cmdFree", Spots.drag)(designer);
    await designer.release("show");
    assert.match(designer.text, /Caption="Free0" Left="40" Top="200"/);
});

test("steps begun while the browser has yet to show a drop's picture stay drawn", async () => {
    const designer = await open();
    let show;
    designer.page.one(".surface").querySelector("img").decode = () => new Promise(resolve => (show = resolve));
    await dragTo("cmdOK", [40, 160])(designer);
    await designer.key("ArrowRight");
    show();
    await designer.settle();
    assert.deepEqual(designer.at("cmdOK"), [48, 160]);
});
