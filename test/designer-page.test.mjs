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

test("the name is shown as (Name), first in the list of names and first in its category, and is still Name to the platform", () => {
    const page = open();
    // as a platform may give them: another property before the name, in its category, and one that comes before it by its letters.
    const given = { ...properties("cmdOK") };
    given.result = { properties: [property("Caption", "OK"), property("Name", "cmdOK"), property("Accelerator", "")], problem: null };
    page.send(given);
    const labels = () => page.all(".property").map(row => row.children[0].textContent);

    assert.deepEqual(labels(), ["(Name)", "Caption", "Accelerator"]);
    page.click(page.all("#tab-name")[0]);
    assert.deepEqual(labels(), ["(Name)", "Accelerator", "Caption"]);
    assert.equal(page.field("Name").getAttribute("aria-label"), "Name");
});

test("an edit answered after the user chose another control leaves them there, with what they type", () => {
    const page = open();
    page.field("Top").focus();
    page.field("Top").select();
    page.type("40");
    page.key("Enter");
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

test("a tool shows its class's icon as path data alone, and one without an icon keeps the room for it", () => {
    const page = open();
    const tool = { group: "Common", width: 80, height: 24 };
    page.send({ type: "toolbox", classes: [{ ...tool, className: "Label", label: "Label", icon: "M2 2H14V14Z" },
        { ...tool, className: "CheckBox", label: "CheckBox", icon: "" }, { ...tool, className: "Frame", label: "Frame" }] });

    const tools = [...page.document.body.querySelectorAll(".tool")];
    for (const button of tools) {
        const [icon, label] = button.children;
        assert.equal(icon.namespaceURI, "http://www.w3.org/2000/svg");
        assert.equal(icon.getAttribute("viewBox"), "0 0 16 16");
        assert.equal(icon.getAttribute("aria-hidden"), "true");
        assert.equal(label.textContent, button.dataset.className);
    }
    assert.deepEqual(tools.map(button => button.children[0].children.map(path => [path.namespaceURI, path.tagName, path.getAttribute("d")])),
        [[["http://www.w3.org/2000/svg", "PATH", "M2 2H14V14Z"]], [], []]);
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
