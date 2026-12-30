// The designer's page as it is built (dist/designer.js), with the editor's answers given by the test: node --test test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPage } from "./support/page.mjs";

const id = (name, index = null) => ({ name, index });
const bounds = (left, top) => ({ left, top, width: 80, height: 24 });
const control = (name, top, more = {}) => ({
    control: name === null ? null : id(name), className: name === null ? "Form" : "CommandButton", parent: null, page: null, bounds: bounds(8, top), isShown: true,
    isContainer: false, canMove: true, canResize: true, pages: [], selectedPage: null, range: null, standIn: null, tabIndex: null, isTabStop: false, ...more,
});
const picture = (version, ...names) => ({
    type: "shown", version,
    result: { picture: { png: "", width: 300, height: 200, scale: 1 }, problem: null, errors: [], controls: [control(null, 0), ...names.map((name, at) => control(name, 8 + 32 * at))] },
});
const property = (name, value) => ({ name, category: "Misc", description: "", value, isDefault: true, editor: "text", choices: [], isReadOnly: false });
const properties = (name, caption = name) => ({
    type: "properties", controls: [id(name)], result: { properties: [property("Name", name), property("Caption", caption), property("Top", "8")], problem: null },
});

/** A page of a platform, showing a form, with cmdOK chosen and its properties listed. */
function open({ canCode = true, state } = {}) {
    const page = loadPage({ state });
    page.send({ type: "platform", canEdit: true, canCode });
    page.send(picture(1, "cmdOK", "txtName"));
    page.click(page.box("cmdOK"));
    page.send(properties("cmdOK"));
    return page;
}

const last = (page, type) => page.posted.filter(message => message.type === type).at(-1);
const inList = (page, name) => page.document.activeElement === page.field(name);

// types a new name on the Name line, then goes to the Caption and begins to type there, before any answer.
function renameThenType(page, newName, caption) {
    page.field("Name").focus();
    page.field("Name").select();
    page.type(newName);
    page.field("Caption").focus();
    page.field("Caption").select();
    page.type(caption);
}

test("after a rename on the Name line, what is typed in the next property stays there and goes to the control under its new name", () => {
    const page = open();
    renameThenType(page, "cmdSave", "Sa");
    const { id: renaming } = last(page, "rename");

    // the platform is asked again as soon as the text changed: under the old name it knows nothing.
    page.send({ type: "properties", controls: [id("cmdOK")], result: { properties: [], problem: null } });
    page.send({ type: "edited", id: renaming, version: 2, select: [id("cmdSave")], problem: null });
    page.send(picture(2, "cmdSave", "txtName"));
    assert.deepEqual(last(page, "select").controls, [id("cmdSave")]);
    assert.ok(inList(page, "Caption"), "the focus left the property being typed");
    page.send(properties("cmdSave", "OK"));

    assert.ok(inList(page, "Caption"));
    assert.equal(page.one(".properties").querySelector("h2").textContent, "cmdSave");
    page.type("ve all");
    page.press("Enter");
    assert.deepEqual(last(page, "edit").action, { kind: "set", controls: [id("cmdSave")], property: "Caption", value: "Save all" });
});

test("a value entered while a rename is on its way is set under the new name, or under the old one when the rename is refused", () => {
    for (const [problem, name] of [[null, "cmdSave"], ["That name is taken.", "cmdOK"]]) {
        const page = open();
        renameThenType(page, "cmdSave", "Save all");
        page.press("Enter");
        assert.equal(last(page, "edit"), undefined, "an edit of a control whose name isn't known yet was asked");
        page.send({ type: "edited", id: last(page, "rename").id, version: 2, select: problem ? [] : [id("cmdSave")], problem });
        assert.deepEqual(last(page, "edit").action, { kind: "set", controls: [id(name)], property: "Caption", value: "Save all" });
    }
});

test("an edit answered after the user chose another control leaves them there, with what they type", () => {
    const page = open();
    page.field("Top").focus();
    page.field("Top").select();
    page.type("40");
    page.press("Enter");
    const { id: set } = last(page, "edit");
    page.click(page.box("txtName"));
    page.send(properties("txtName"));
    page.field("Caption").focus();
    page.field("Caption").select();
    page.type("Boat");

    page.send({ type: "edited", id: set, version: 2, select: [id("cmdOK")], problem: null });
    page.send(picture(2, "cmdOK", "txtName"));

    assert.ok(inList(page, "Caption"));
    assert.equal(page.field("Caption").value, "Boat");
    assert.deepEqual(last(page, "select").controls, [id("txtName")]);
});

test("a control added while the user is in the property list doesn't take the focus, or the text being typed", () => {
    for (const typed of [false, true]) {
        const page = open();
        page.send({ type: "toolbox", classes: [{ className: "CommandButton", label: "Button", group: "Common", width: 80, height: 24 }] });
        page.one(".tool").fire("click", { detail: 0 });
        const { id: added } = last(page, "edit");
        page.field("Caption").focus();
        if (typed) {
            page.field("Caption").select();
            page.type("Sa");
        }
        page.send({ type: "edited", id: added, version: 2, select: [id("cmdNew")], problem: null });
        page.send(picture(2, "cmdOK", "txtName", "cmdNew"));

        assert.deepEqual(last(page, "select").controls, [id(typed ? "cmdOK" : "cmdNew")]);
        assert.ok(inList(page, "Caption"), `typed: ${typed}`);
        assert.equal(page.field("Caption").value, typed ? "Sa" : "cmdOK");
    }
});

test("an added control gets the focus when the user is on the form", () => {
    const page = open();
    page.send({ type: "toolbox", classes: [{ className: "CommandButton", label: "Button", group: "Common", width: 80, height: 24 }] });
    page.one(".tool").fire("click", { detail: 0 });
    page.send({ type: "edited", id: last(page, "edit").id, version: 2, select: [id("cmdNew")], problem: null });
    page.send(picture(2, "cmdOK", "txtName", "cmdNew"));

    assert.equal(page.document.activeElement, page.box("cmdNew"));
});

test("a control renamed in the editor's box keeps its focus and stays chosen", () => {
    const page = open();
    const box = page.box("cmdOK");
    page.send({ type: "renamed", version: 2, from: id("cmdOK"), select: id("cmdSave") });
    page.send(picture(2, "cmdSave", "txtName"));

    assert.equal(page.document.activeElement, box);
    assert.equal(page.box("cmdSave"), box);
    assert.deepEqual(last(page, "select").controls, [id("cmdSave")]);
});

test("the box of a new name is of the chosen control, while the list still shows another's properties", () => {
    const page = open();
    page.click(page.box("txtName"));
    page.send({ type: "askRename" });

    assert.deepEqual(last(page, "askName"), { type: "askName", control: id("txtName"), name: "txtName" });
});

test("the groups of the toolbox and the properties fold on a platform that has no code", () => {
    const page = open({ canCode: false });
    page.send({ type: "toolbox", classes: [{ className: "CommandButton", label: "Button", group: "Common", width: 80, height: 24 }] });

    for (const area of ["toolbox/Common", "properties/Misc"]) {
        const group = page.one(`[data-fold="${area}"]`);
        page.click(group.querySelector(".fold"));
        assert.ok(group.querySelector(".content").hidden, area);
        assert.deepEqual(last(page, "fold"), { type: "fold", group: area, folded: true });
    }
});

test("a page made again asks about the selection it kept, so its properties and events come by themselves", () => {
    const page = loadPage({ state: { selection: ["cmdOK"] } });
    page.send({ type: "platform", canEdit: true, canCode: true });
    page.send(picture(1, "cmdOK", "txtName"));

    assert.deepEqual(page.posted.filter(message => message.type === "select"), [{ type: "select", controls: [id("cmdOK")], reveal: false }]);
    // asked once: a later picture of the same selection asks nothing.
    page.send(picture(2, "cmdOK", "txtName"));
    assert.equal(page.posted.filter(message => message.type === "select").length, 1);
});

test("a handler's refusal goes when a later one works, and the picture's own sentence comes back", () => {
    const page = open();
    const problem = () => {
        const element = page.one(".problem");
        return element.hidden ? null : element.textContent;
    };
    page.send({ type: "handled", problem: "No such event." });
    assert.equal(problem(), "No such event.");
    page.send({ type: "handled", problem: null });
    assert.equal(problem(), null);

    const shown = picture(2, "cmdOK", "txtName");
    shown.result.problem = "The document has errors.";
    page.send(shown);
    page.send({ type: "handled", problem: null });
    assert.equal(problem(), "The document has errors.");
    page.send({ type: "handled", problem: "No such event." });
    page.send({ type: "handled", problem: null });
    assert.equal(problem(), "The document has errors.");
});
