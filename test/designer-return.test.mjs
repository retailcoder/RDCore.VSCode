// A designer the user comes back to: VS Code has made its page again, with only the state the old one kept. node --test test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { button, openDesigner } from "./support/designer.mjs";

const selected = page => page.all('.box[aria-selected="true"]').map(box => box.getAttribute("title").split(",")[0]);
const open = async () => {
    const designer = await openDesigner([button("cmdOK", 8), button("cmdTwo", 40)]);
    designer.page.click(designer.page.box("cmdOK"));
    await designer.settle();
    return designer;
};

test("a control renamed by a name typed and not entered is selected on coming back, though the old page never drew its new name", async () => {
    const designer = await open();
    designer.page.fill("Name", "cmdSave");
    designer.hold("show");
    await designer.run("rdcore.designer.viewCode");

    const page = await designer.makeAgain();
    await designer.release("show");

    assert.deepEqual(selected(page), ["cmdSave"]);
    assert.equal(page.field("Name").value, "cmdSave");
    assert.deepEqual(designer.unknown, []);
});

test("several controls, and the form, are selected on coming back as they were", async () => {
    for (const [more, expected] of [[page => page.click(page.box("cmdTwo"), { ctrlKey: true }), ["cmdOK", "cmdTwo"]], [page => page.click(page.one(".surface")), []]]) {
        const designer = await open();
        more(designer.page);
        await designer.settle();

        const page = await designer.makeAgain();

        assert.deepEqual(selected(page), expected);
    }
});

test("the arrow keys move the selected control at once on coming back", async () => {
    const designer = await open();
    const page = await designer.makeAgain();

    page.key("ArrowRight");
    page.keyUp();
    await designer.settle();

    assert.ok(designer.control("cmdOK").left > 8);
});

test("a page made again while the user is elsewhere takes no focus until VS Code gives it the keyboard", async () => {
    const designer = await open();

    const page = await designer.makeAgain({ focused: false });
    assert.equal(page.document.activeElement, page.document.body);
    page.takeFocus();

    assert.equal(page.document.activeElement, page.box("cmdOK"));
});

test("a designer restored with a window and hidden before its first picture still selects what it kept", async () => {
    const designer = await open();
    designer.hold("show");
    const restored = designer.restore({ selection: ["cmdTwo"] });
    await designer.settle();

    const page = await restored.makeAgain();
    await designer.release("show");

    assert.deepEqual(selected(page), ["cmdTwo"]);
});
