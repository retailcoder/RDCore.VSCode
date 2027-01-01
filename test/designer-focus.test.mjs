// The user comes back to a designer: the same text is shown again, as a picture file of the form may have changed on disk. node --test test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { openDesigner } from "./support/designer.mjs";

// a platform whose picture is what the files of the project have now, which no text says.
async function withPicture() {
    const disk = { png: "AAAA", fails: false };
    const controls = [null, "cmdOK"].map(name => ({
        control: name && { name, index: null }, className: name ? "CommandButton" : "Form", parent: null, page: null, bounds: { left: 8, top: 8, width: 80, height: 24 },
        isShown: true, isContainer: false, canMove: true, canResize: true, pages: [], selectedPage: null, range: null, standIn: null, tabIndex: null, isTabStop: false,
    }));
    const caption = { name: "Caption", category: "Misc", description: "", value: "Go", isDefault: false, editor: "text", choices: [], isReadOnly: false };
    const answers = {
        show: () => ({ picture: { png: disk.png, width: 300, height: 200, scale: 1 }, problem: null, errors: [], controls }),
        properties: () => ({ problem: null, properties: [caption] }),
        toolbox: () => ({ classes: [] }),
        events: () => ({ events: [], problem: null }),
    };
    const designer = await openDesigner([], {
        answer: method => {
            if (disk.fails && method.endsWith("/show")) {
                throw new Error("gone");
            }
            return answers[method.split("/").at(-1)]();
        },
    });
    const { page, settle } = designer;
    const told = [];
    const send = page.send;
    page.send = message => (told.push(message.type), send(message));
    return Object.assign(designer, {
        disk,
        image: () => page.one(".surface").querySelector("img").src,
        shows: () => designer.asked.filter(({ method }) => method === "show").length,
        pictures: () => told.filter(type => type === "shown").length,
        async comeBack() {
            page.takeFocus();
            await settle();
        },
    });
}

test("coming back to the designer, or to VS Code's window, draws the picture that the files give now", async () => {
    for (const comeBack of [
        designer => designer.comeBack(),
        async designer => {
            await designer.focusWindow(false);
            await designer.focusWindow(true);
        },
    ]) {
        const designer = await withPicture();
        const before = designer.shows();
        designer.disk.png = "BBBB";
        await comeBack(designer);
        assert.deepEqual([designer.shows() - before, designer.image()], [1, "data:image/png;base64,BBBB"]);
    }
});

test("the same answer is not told to the page", async () => {
    const designer = await withPicture();
    const before = [designer.shows(), designer.pictures()];
    await designer.comeBack();
    assert.deepEqual([designer.shows() - before[0], designer.pictures() - before[1]], [1, 0]);
});

test("a return that many events tell of is one request", async () => {
    const designer = await withPicture();
    const before = designer.shows();
    designer.hold("show");
    await designer.focusWindow(false);
    await designer.focusWindow(true);
    await designer.comeBack();
    await designer.comeBack();
    await designer.release("show");
    assert.equal(designer.shows() - before, 1);
});

test("nothing is asked while the window keeps its focus, in a hidden designer, under the mouse or while a value is typed", async () => {
    for (const leave of [
        designer => designer.focusWindow(true),
        async designer => {
            designer.hidePanel();
            await designer.focusWindow(false);
            await designer.focusWindow(true);
            await designer.comeBack();
        },
        async designer => {
            designer.page.press(designer.page.box("cmdOK"));
            await designer.comeBack();
        },
        async designer => {
            designer.page.click(designer.page.box("cmdOK"));
            await designer.settle();
            designer.page.fill("Caption", "Stop");
            await designer.comeBack();
        },
    ]) {
        const designer = await withPicture();
        const before = designer.shows();
        await leave(designer);
        assert.equal(designer.shows() - before, 0, String(leave));
    }
});

test("after a picture that failed, the same answer as before is told again", async () => {
    const designer = await withPicture();
    const said = () => designer.page.one(".problem").textContent;
    designer.disk.fails = true;
    await designer.comeBack();
    assert.match(said(), /gone/);
    designer.disk.fails = false;
    await designer.comeBack();
    assert.equal(said(), "");
});
