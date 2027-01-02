// The keys between a form's designer and its code (package.json's keybindings, and the commands they run): node --test test/
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { test } from "node:test";
import { button, openDesigner } from "./support/designer.mjs";

const viewCode = "rdcore.designer.viewCode";
const openForm = "rdcore.openFormDesigner";
const open = () => openDesigner([button("cmdOK", 8)]);
const code = { path: "/lab/Main.rdform", viewColumn: undefined, preview: false, selection: undefined };

test("the code of the designer's form is its module, shown with the cursor where it was and no preview tab replaced", async () => {
    const designer = await open();

    await designer.run(viewCode);

    assert.deepEqual(designer.shown, [code]);
});

test("the code open already is shown in its group, the user's own first", async () => {
    for (const [columns, column] of [[[["designer:/lab/Main.xaml"], ["/lab/Main.rdform"]], 2], [[["/lab/Main.rdform"], ["/lab/Main.rdform"]], 2]]) {
        const designer = await open();
        designer.showTabs(columns, { closed: [] }, 2);

        await designer.run(viewCode);

        assert.deepEqual(designer.shown, [{ ...code, viewColumn: column }]);
    }
});

test("a form with no module says so, and shows nothing", async () => {
    const designer = await open();
    designer.remove("/lab/Main.rdform");

    await designer.run(viewCode);

    assert.deepEqual(designer.shown, []);
    assert.deepEqual(designer.messages, ["This .xaml file has no .rdform file beside it, so it isn't an RDForms form."]);
});

test("a value typed and not entered is set before the code is shown, and its field keeps the focus", async () => {
    const designer = await open();
    designer.page.click(designer.page.box("cmdOK"));
    await designer.settle();
    designer.page.fill("Caption", "Go");
    designer.hold("edit");

    await designer.run(viewCode);
    assert.deepEqual(designer.shown, []);
    await designer.release("edit");

    assert.equal(designer.control("cmdOK").caption, "Go");
    assert.deepEqual(designer.shown, [code]);
    assert.equal(designer.page.document.activeElement, designer.page.field("Caption"));
});

test("a typed value the platform can't set keeps the user in the designer", async () => {
    const designer = await open();
    designer.page.click(designer.page.box("cmdOK"));
    await designer.settle();
    designer.page.fill("Caption", "Go");
    designer.fail("edit");

    await designer.run(viewCode);

    assert.deepEqual(designer.shown, []);
});

test("a form renamed by a name typed and not entered shows the code under its new name", async () => {
    const designer = await open();
    designer.page.fill("Name", "Other");

    await designer.run(viewCode);

    assert.deepEqual(designer.shown, [{ ...code, path: "/lab/Other.rdform" }]);
});

test("a name the platform refuses keeps the user in the designer", async () => {
    const designer = await openDesigner([button("cmdOK", 8), button("cmdTwo", 40)]);
    designer.page.click(designer.page.box("cmdOK"));
    await designer.settle();
    designer.page.fill("Name", "cmdTwo");

    await designer.run(viewCode);

    assert.deepEqual(designer.shown, []);
});

test("the designer of a form's code opens where the user is, or comes to the front where it is open already", async () => {
    for (const [columns, viewColumn] of [
        [[["*/lab/Main.rdform"]], undefined],
        [[["*/lab/Main.rdform"], ["designer:/lab/Main.xaml"]], 2],
        [[["designer:/lab/Main.xaml", "*/lab/Main.rdform"]], 1],
        // another form's designer, and the form's own text, aren't its designer.
        [[["*/lab/Main.rdform"], ["designer:/lab/Other.xaml", "/lab/Main.xaml"]], undefined],
    ]) {
        const designer = await open();
        designer.showTabs(columns);

        await designer.run(openForm);

        assert.deepEqual(designer.opened(), [{ path: "/lab/Main.xaml", viewColumn, preview: false }], JSON.stringify(columns));
    }
});

// VS Code keeps F7 and Shift+F7 (its next and previous highlighted name) everywhere else, and a user can give either command another key.
test("F7 is bound in the designer alone, and Shift+F7 in the code of a form that has one", () => {
    const { contributes } = JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    assert.deepEqual(contributes.keybindings, [
        { command: viewCode, key: "f7", when: "activeCustomEditorId == rdcore.formDesigner && !editorTextFocus" },
        { command: openForm, key: "shift+f7", when: "editorTextFocus && !isInDiffEditor && resourceExtname =~ /^\\.rdform$/i && resource in rdcore.formFiles" },
    ]);
    for (const { command } of contributes.keybindings) {
        assert.equal(contributes.commands.find(one => one.command === command)?.category, "RDCore", command);
    }
});
