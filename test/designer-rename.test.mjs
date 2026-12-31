// What is going on in the designer while a control's name changes: the page and the editor as they are built, and answers that come when a test says
// (support/designer.mjs). Each test ends with the platform never asked about a name the text didn't have: node --test test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { button, openDesigner } from "./support/designer.mjs";

const last = (page, type) => page.posted.filter(message => message.type === type).at(-1);
const selected = page => page.all(".box").filter(box => box.classList.contains("selected")).map(box => box.getAttribute("title").split(",")[0]);
const listed = page => {
    const list = page.one("#control-list");
    return list.options[list.selectedIndex].textContent.replace(/ \(.*\)$/, "").trim();
};
const problem = page => (page.one(".problem").hidden ? null : page.one(".problem").textContent);
const box = (page, title) => page.all(".box").find(one => one.getAttribute("title").startsWith(`${title},`));
const edits = designer => designer.asked.filter(({ method }) => method === "edit").map(({ action }) => action);

/** A designer on a form of cmdOK, cmdTwo, and what is given, with a control selected. */
async function open(name = "cmdOK", ...more) {
    const designer = await openDesigner([button("cmdOK", 8), button("cmdTwo", 40), ...more]);
    if (name) {
        designer.page.click(box(designer.page, name));
        await designer.settle();
    }
    return designer;
}

async function askName({ page, boxes, settle }) {
    page.key("F2");
    await settle();
    return boxes.at(-1);
}

function sameEverywhere({ page, unknown }, ...names) {
    assert.deepEqual(selected(page), names);
    assert.equal(listed(page), names.length > 1 ? "severalControls" : names[0]);
    assert.equal(problem(page), null);
    assert.deepEqual(unknown, []);
}

// the text has the new name before the edit is said to be applied, as VS Code saves the files in between: the picture comes in either order.
for (const first of ["the picture", "the end of the save"]) {
    test(`a control renamed in the box stays selected and keeps the focus, with ${first} first`, async () => {
        const designer = await open();
        const { page } = designer;
        const element = page.box("cmdOK");
        const input = await askName(designer);
        designer.hold("save", "show", "properties");
        input.enter("cmdSave");
        await designer.settle();
        await designer.release(...(first === "the picture" ? ["show", "properties", "save"] : ["save", "properties", "show"]));

        sameEverywhere(designer, "cmdSave");
        assert.equal(page.document.activeElement, element);
        page.fill("Caption", "Save");
        page.key("Enter");
        await designer.settle();
        assert.equal(designer.control("cmdSave").caption, "Save");
    });
}

// what the user does with the mouse or the arrow keys, in the steps between which the rename can end.
const gestures = {
    "a drag": {
        begin: page => page.press(box(page, "cmdOK") ?? box(page, "cmdSave")), go: page => page.moveTo(16, 24), end: page => page.release(),
        result: { left: 24, top: 32, width: 80, height: 24 },
    },
    "a resize": {
        begin: page => page.press(page.one(".handle.se")), go: page => page.moveTo(16, 24), end: page => page.release(), result: { left: 8, top: 8, width: 96, height: 48 },
    },
    "the arrow keys": {
        begin: page => (page.press(box(page, "cmdOK")), page.release(), page.key("ArrowRight")), go: page => page.key("ArrowRight"), end: page => page.keyUp(),
        result: { left: 24, top: 8, width: 80, height: 24 },
    },
};
const outcomes = { "done": () => {}, "refused by the platform": () => {}, "failed": designer => designer.fail("rename"), "refused by VS Code": designer => designer.refuseEdits() };
for (const [what, { begin, go, end, result }] of Object.entries(gestures)) {
    for (const [outcome, prepare] of Object.entries(outcomes)) {
        test(`${what} of a control whose rename is ${outcome} meanwhile moves the control`, async () => {
            // before the first move, during them, and after the last.
            for (const answered of [0, 1, 2]) {
                const designer = await open();
                const { page } = designer;
                prepare(designer);
                designer.hold("rename");
                page.field("Name").focus();
                page.field("Name").select();
                page.type(outcome === "refused by the platform" ? "cmdTwo" : "cmdSave");
                for (const [at, step] of [begin, go, end].entries()) {
                    step(page);
                    if (at === answered) {
                        await designer.release("rename");
                    }
                }
                await designer.settle();

                const name = outcome === "done" ? "cmdSave" : "cmdOK";
                const { left, top, width, height } = designer.control(name);
                assert.deepEqual({ left, top, width, height }, result, `answered after step ${answered}`);
                assert.deepEqual(selected(page), [name]);
                assert.equal(edits(designer).length, 1);
                assert.deepEqual(designer.unknown, []);
            }
        });
    }
}

test("what is typed in the next property while the Name line's rename is on its way stays there, and is set under the name there is then", async () => {
    for (const [name, order] of [["cmdSave", ["rename", "show", "properties", "save"]], ["cmdSave", ["rename", "save", "properties", "show"]], ["cmdTwo", ["rename", "show", "properties", "save"]]]) {
        for (const enter of ["before", "after"]) {
            const designer = await open();
            const { page } = designer;
            designer.hold("rename", "show", "properties", "save");
            page.fill("Name", name);
            page.fill("Caption", "Sa");
            if (enter === "before") {
                page.type("ve all");
                page.key("Enter");
                assert.deepEqual(edits(designer), [], "asked before the rename is done");
            }
            await designer.release(...order);
            assert.equal(page.document.activeElement, page.field("Caption"));
            if (enter === "after") {
                page.type("ve all");
                page.key("Enter");
                await designer.settle();
            }

            const now = name === "cmdTwo" ? "cmdOK" : name;
            assert.equal(designer.control(now).caption, "Save all", `${name}, ${order}, ${enter}`);
            assert.deepEqual([selected(page), listed(page), page.field("Name").value], [[now], now, now]);
            assert.deepEqual(designer.unknown, []);
        }
    }
});

test("a rename that VS Code refuses because the user typed in the text leaves the control its name", async () => {
    const designer = await open();
    designer.refuseEdits(() => designer.type(form => ({ ...form, caption: "Typed" })));
    designer.page.fill("Name", "cmdSave");
    designer.page.fill("Caption", "Go");
    designer.page.key("Enter");
    await designer.settle();

    assert.equal(designer.control("cmdOK").caption, "Go");
    assert.deepEqual([selected(designer.page), designer.page.field("Name").value, designer.unknown], [["cmdOK"], "cmdOK", []]);
});

test("a rename the user gives up at the platform's question leaves the Name line, and the control, the name there is", async () => {
    const designer = await open();
    designer.giveUpRenames();
    designer.page.fill("Name", "cmdSave");
    designer.page.key("Enter");
    await designer.settle();

    assert.equal(designer.page.field("Name").value, "cmdOK");
    assert.ok(designer.control("cmdOK"));
    sameEverywhere(designer, "cmdOK");
});

test("a control renamed twice before the first answer has the last name, also when that is its first one", async () => {
    for (const second of ["cmdLast", "cmdOK"]) {
        const designer = await open();
        const { page } = designer;
        designer.hold("rename");
        page.fill("Name", "cmdSave");
        page.key("Enter");
        page.fill("Name", second);
        page.key("Enter");
        await designer.release("rename");

        sameEverywhere(designer, second);
        assert.equal(page.field("Name").value, second);
        assert.deepEqual(designer.form().controls.map(({ name }) => name), [second, "cmdTwo"]);
    }
});

test("a name typed that the control has already asks for no rename", async () => {
    const designer = await open();
    designer.hold("rename");
    for (let time = 0; time < 2; time++) {
        designer.page.fill("Name", "cmdSave");
        designer.page.key("Enter");
    }
    await designer.release("rename");

    assert.deepEqual(designer.asked.filter(({ method }) => method === "rename").map(({ newName }) => newName), ["cmdSave"]);
    sameEverywhere(designer, "cmdSave");
});

test("the box asked for during a rename begins with the name the control has after it", async () => {
    const designer = await open();
    designer.hold("rename");
    designer.page.fill("Name", "cmdSave");
    designer.page.press(box(designer.page, "cmdOK"));
    designer.page.release();
    await askName(designer);
    assert.equal(designer.boxes.length, 0);
    await designer.release("rename");
    const [input] = designer.boxes;
    assert.equal(input.value, "cmdSave");
    input.enter("cmdLast");
    await designer.settle();

    sameEverywhere(designer, "cmdLast");
});

test("Enter during a rename goes to the code of the control under its new name", async () => {
    const designer = await open();
    designer.hold("rename");
    designer.page.fill("Name", "cmdSave");
    designer.page.click(box(designer.page, "cmdOK"));
    designer.page.key("Enter");
    await designer.release("rename");

    assert.deepEqual(designer.asked.filter(({ method }) => method === "handler").map(({ control }) => control), [{ name: "cmdSave", index: null }]);
    sameEverywhere(designer, "cmdSave");
});

test("the box is of the selected control while the list still shows another's properties, and of the form when nothing is selected", async () => {
    const designer = await open();
    designer.hold("properties");
    designer.page.click(box(designer.page, "cmdTwo"));
    assert.equal((await askName(designer)).value, "cmdTwo");
    await designer.release("properties");
    designer.page.click(designer.page.one(".surface"));
    assert.equal((await askName(designer)).value, "Main");
});

test("several controls selected during a rename stay selected, and are changed together", async () => {
    const designer = await open();
    designer.hold("rename");
    designer.page.fill("Name", "cmdSave");
    designer.page.click(box(designer.page, "cmdTwo"), { ctrlKey: true });
    await designer.release("rename");
    sameEverywhere(designer, "cmdSave", "cmdTwo");
    designer.page.fill("Top", "72");
    designer.page.key("Enter");
    await designer.settle();

    assert.deepEqual(designer.form().controls.map(({ top }) => top), ["72", "72"]);
    sameEverywhere(designer, "cmdSave", "cmdTwo");
});

test("an element of a control array is renamed with the others, and the one selected meanwhile stays selected", async () => {
    const designer = await open("opt(0)", button("opt", 72, { index: 0 }), button("opt", 104, { index: 1 }));
    designer.hold("rename");
    designer.page.fill("Name", "choice");
    designer.page.click(box(designer.page, "opt(1)"));
    await designer.release("rename");
    designer.page.fill("Caption", "Second");
    designer.page.key("Enter");
    await designer.settle();

    sameEverywhere(designer, "choice(1)");
    assert.deepEqual(designer.form().controls.slice(2).map(({ name, caption }) => [name, caption]), [["choice", "opt"], ["choice", "Second"]]);
});

test("a container is renamed while its child is dragged, and then the container with it", async () => {
    const designer = await open("fraBoat", button("fraBoat", 80, { isContainer: true, width: 200, height: 100 }), button("chkVest", 16, { parent: "fraBoat" }));
    const { page } = designer;
    designer.hold("rename");
    page.fill("Name", "fraShip");
    page.press(box(page, "chkVest"));
    page.moveTo(16, 0);
    await designer.release("rename");
    page.release();
    await designer.settle();
    sameEverywhere(designer, "chkVest");
    page.press(box(page, "fraShip"));
    page.moveTo(0, 8);
    const child = box(page, "chkVest");
    assert.equal(child.style.top, "104px");
    page.release();
    await designer.settle();

    assert.equal(designer.control("fraShip").top, 88);
    const { parent, left, top } = designer.control("chkVest");
    assert.deepEqual({ parent, left, top }, { parent: "fraShip", left: 24, top: 16 });
    sameEverywhere(designer, "fraShip");
});

test("while the form is renamed the properties take no typing, and they do again under its new name", async () => {
    const designer = await open(null);
    const { page } = designer;
    page.click(page.one(".surface"));
    await designer.settle();
    designer.hold("rename", "save");
    page.fill("Name", "Rental");
    page.fill("Caption", "Boats");
    assert.deepEqual([page.field("Caption").value, problem(page)], ["Main", "renamingForm"]);
    await designer.release("rename", "save");
    assert.equal(page.document.activeElement, page.field("Caption"));
    page.fill("Caption", "Boats");
    page.key("Enter");
    await designer.settle();

    assert.deepEqual([designer.form().name, designer.form().caption], ["Rental", "Boats"]);
    assert.equal(designer.asked.filter(({ method }) => method === "edit").at(-1).uri, "file:///lab/Rental.xaml");
    assert.equal(problem(page), null);
    // the page shows the document under its new name.
    page.click(box(page, "cmdOK"));
    await designer.settle();
    page.fill("Caption", "Go");
    page.key("Enter");
    await designer.settle();
    assert.equal(designer.control("cmdOK").caption, "Go");
    assert.equal(page.field("Caption").value, "Go");
});

test("a form that is not renamed after all takes typing again", async () => {
    for (const outcome of ["given up", "refused"]) {
        const designer = await open(null);
        const { page } = designer;
        if (outcome === "given up") {
            designer.giveUpRenames();
        }
        page.fill("Name", outcome === "refused" ? "cmdOK" : "Rental");
        page.field("Caption").focus();
        await designer.settle();
        page.fill("Caption", "Boats");
        page.key("Enter");
        await designer.settle();

        assert.deepEqual([designer.form().name, designer.form().caption], ["Main", "Boats"], outcome);
        assert.equal(page.field("Name").value, "Main", outcome);
    }
});

// VS Code closes the designer of a renamed file before the rename is said to be done, and opens another.
const renameForm = async (designer, by) => {
    const { page } = designer;
    designer.hold("save");
    if (by === "the box") {
        page.click(page.one(".surface"));
        (await askName(designer)).enter("Order");
    } else {
        page.fill("Name", "Order");
        if (by === "Tab") {
            page.field("Caption").focus();
        } else {
            page.key("Enter");
        }
    }
    await designer.settle();
    await designer.closeAndRename(1, [["*/lab/Order.xaml"]], ["/lab/Main.xaml", "/lab/Order.xaml"]);
    const next = designer.openAnother("/lab/Order.xaml");
    await designer.release("save");
    return next;
};

test("the designer opened under a form's new name goes on where the user was: on the property, or on the drawing", async () => {
    for (const [by, focused] of [["Tab", page => page.field("Caption")], ["Enter", page => page.field("Name")], ["the box", page => page.one(".surface")]]) {
        const next = await renameForm(await open(null), by);
        assert.ok(focused(next));
        assert.equal(next.document.activeElement, focused(next), by);
        assert.equal(next.field("Caption").readOnly, false);
    }
});

test("a designer opened by itself takes no focus, nor does one opened after the one that went on", async () => {
    const designer = await open(null);
    await renameForm(designer, "Tab");
    for (const page of [(await open(null)).page, designer.openAnother("/lab/Order.xaml")]) {
        await designer.settle();
        assert.equal(page.document.activeElement, page.document.body);
    }
});

test("the designer comes back in place of the text VS Code shows of a renamed form, or of one in a renamed folder", async () => {
    for (const [shown, from, to] of [["/lab/Order.xaml", "/lab/Main.xaml", "/lab/Order.xaml"], ["/shop/Main.xaml", "/lab", "/shop"]]) {
        const designer = await open(null);
        await designer.closeAndRename(1, [[`*${shown}`]], ["/lab/Other.bas", "/lab/More.bas"], [from, to]);
        assert.deepEqual(designer.reopened(), ["here"]);
    }
});

test("no designer is opened for another file's rename, or in place of a text that was open beside it", async () => {
    for (const [tabs, from, to] of [[[["*/lab/Main.xaml"]], "/lab/Other.bas", "/lab/More.bas"], [[["*/lab/Order.xaml"], ["*/lab/Other.bas"]], "/lab/Main.xaml", "/lab/Order.xaml"]]) {
        const designer = await open(null);
        await designer.closeAndRename(2, tabs, [from, to]);
        assert.deepEqual(designer.reopened(), []);
    }
});

test("a designer behind another tab comes back once its tab is shown, and once only", async () => {
    const designer = await open(null);
    await designer.closeAndRename(1, [["*/lab/Program.bas", "/lab/Order.xaml!"]], ["/lab/Main.xaml", "/lab/Order.xaml"]);
    assert.deepEqual(designer.reopened(), []);
    designer.showTabs([["/lab/Program.bas", "*/lab/Order.xaml!"]]);
    await designer.settle();
    assert.deepEqual(designer.reopened(), ["here"]);
    // the text the user opens later is what they asked for.
    designer.showTabs([["*/lab/Order.xaml"]]);
    await designer.settle();
    assert.deepEqual(designer.reopened(), []);
});

test("a designer in another column comes back there without the focus, unless its text isn't saved: VS Code would ask about it", async () => {
    for (const [text, reopened] of [["*/lab/Order.xaml", ["/lab/Order.xaml in 2"]], ["*/lab/Order.xaml!", []]]) {
        const designer = await open(null);
        await designer.closeAndRename(2, [["*/lab/Program.bas"], [text]], ["/lab/Main.xaml", "/lab/Order.xaml"]);
        assert.deepEqual(designer.reopened(), reopened);
    }
});

test("an Undo of a rename, and its Redo, keep the control selected, and what is under way goes to the name there is", async () => {
    const designer = await open();
    const { page } = designer;
    designer.remember();
    page.fill("Name", "cmdSave");
    page.key("Enter");
    await designer.settle();
    designer.remember();

    for (const [text, name] of [[0, "cmdOK"], [1, "cmdSave"], [0, "cmdOK"]]) {
        const before = designer.control(name === "cmdOK" ? "cmdSave" : "cmdOK").left;
        page.press(page.all(".box")[0]);
        page.moveTo(16, 0);
        await designer.goTo(text);
        page.release();
        await designer.settle();
        assert.equal(designer.control(name).left, before + 16);
        sameEverywhere(designer, name);
        await designer.goTo(text);
        sameEverywhere(designer, name);
    }
});

test("a name a renamed control has left goes to another one, and the two aren't taken for each other", async () => {
    const designer = await open(null);
    const { page } = designer;
    const add = async () => {
        page.one(".tool").fire("click", { detail: 0 });
        await designer.settle();
        sameEverywhere(designer, "CommandButton1");
    };
    await add();
    page.fill("Name", "cmdFirst");
    page.key("Enter");
    await designer.settle();
    await add();
    page.fill("Caption", "Second");
    page.key("Enter");
    await designer.settle();
    page.fill("Name", "cmdSecond");
    page.key("Enter");
    await designer.settle();
    await add();
    page.click(box(page, "cmdFirst"));
    await designer.settle();
    page.fill("Caption", "First");
    page.key("Enter");
    await designer.settle();

    sameEverywhere(designer, "cmdFirst");
    assert.deepEqual(designer.form().controls.slice(2).map(({ name, caption }) => [name, caption]),
        [["cmdFirst", "First"], ["cmdSecond", "Second"], ["CommandButton1", "CommandButton1"]]);
});

test("a renamed control takes the name of one that was deleted", async () => {
    const designer = await open("cmdTwo");
    const { page } = designer;
    page.fill("Name", "cmdGone");
    page.key("Enter");
    await designer.settle();
    page.click(box(page, "cmdGone"));
    page.key("Delete");
    await designer.settle();
    // the properties of a control just deleted are asked for once more, until the picture shows that it is gone.
    designer.unknown.length = 0;
    page.click(box(page, "cmdOK"));
    await designer.settle();
    page.fill("Name", "cmdGone");
    page.key("Enter");
    await designer.settle();
    page.fill("Caption", "Go");
    page.key("Enter");
    await designer.settle();

    sameEverywhere(designer, "cmdGone");
    assert.equal(designer.control("cmdGone").caption, "Go");
});

test("a page made again after a rename has the renamed control selected, and so has a second designer that had it", async () => {
    const designer = await open();
    const other = designer.openAnother();
    await designer.settle();
    other.click(box(other, "cmdOK"));
    await designer.settle();
    designer.page.fill("Name", "cmdSave");
    designer.page.key("Enter");
    await designer.settle();

    sameEverywhere({ page: other, unknown: designer.unknown }, "cmdSave");
    const again = await designer.makeAgain();
    sameEverywhere({ page: again, unknown: designer.unknown }, "cmdSave");
    assert.deepEqual(last(again, "select").controls.length, 1);
});
