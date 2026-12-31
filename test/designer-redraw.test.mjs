// An answer of the editor that comes between the press and the release of the mouse: what is pressed stays on the page, so the click happens (dist/designer.js
// over the stand-in of support/page.mjs, whose mouse gives no click to what was taken out under it): node --test test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPage } from "./support/page.mjs";

const id = name => ({ name, index: null });
const control = (name, top) => ({
    control: name && id(name), className: name ? "CommandButton" : "Form", parent: null, page: null, bounds: { left: 8, top, width: 80, height: 24 }, isShown: true,
    isContainer: false, canMove: true, canResize: true, pages: [], selectedPage: null, range: null, standIn: null, tabIndex: null, isTabStop: false,
});
const error = { range: { start: { line: 2, character: 4 }, end: { line: 2, character: 8 } }, message: "Unknown." };
const picture = (version, errors = []) => ({
    type: "shown", version,
    result: { picture: { png: "", width: 300, height: 200, scale: 1 }, problem: null, errors, controls: [control(null, 0), control("cmdOK", 8), control("cmdTwo", 40)] },
});
const property = (name, value, more = {}) => ({ name, category: "Misc", description: `${name}.`, value, isDefault: true, editor: "text", choices: [], isReadOnly: false, ...more });
const choices = ["Left", "Center"].map(value => ({ value, label: value }));
const changed = { isDefault: false };
const listed = (top, back = "#000000") => ({
    type: "properties", controls: [id("cmdOK")], result: {
        problem: null, properties: [
            property("Top", top, top === "8" ? {} : changed),
            property("Caption", "Go", changed),
            property("Align", "Left", { editor: "choice", choices }),
            property("Font", "Segoe UI", { choices }),
            property("BackColor", back, { editor: "color", ...changed }),
        ],
    },
});
const events = handled => ({ type: "events", control: id("cmdOK"), result: { events: [{ name: "Click", description: "", isDefault: true, isHandled: handled }], problem: null } });
const tools = { type: "toolbox", classes: [{ className: "CommandButton", label: "Button", group: "Common", width: 80, height: 24 }] };
const platform = { type: "platform", canEdit: true, canCode: true };

function open(tab = "category") {
    const page = loadPage();
    page.send({ type: "panels", panels: { toolbox: 150, properties: 280, tab, snap: true, grid: true } });
    page.send(platform);
    page.send(tools);
    page.send(picture(1, [error]));
    page.click(page.box("cmdOK"));
    page.send(listed("8"));
    page.send(events(false));
    return page;
}

const last = (page, type) => page.posted.filter(message => message.type === type).at(-1);
// two elements are compared as such: a message that shows both walks the whole page.
const isSame = (element, other, message) => assert.ok(element === other, message);
const edits = page => page.posted.filter(message => message.type === "edit").map(({ action }) => [action.property, action.value]);
const reset = (page, name) => page.row(name).querySelector(".reset");
// the editor's answer to the last edit: it, the picture of the new text, and the properties read again.
const answer = (page, properties) => {
    page.send({ type: "edited", id: last(page, "edit").id, version: 2, select: [], problem: null });
    page.send(picture(2, [error]));
    page.send(properties);
};

/** Types a value and, without Enter, presses something else; the answer to the value comes before the mouse is let go. */
function typeAndPress(page, target, { name = "Top", value = "40", properties = listed(value) } = {}) {
    page.fill(name, value);
    const pressed = target();
    page.press(pressed);
    assert.deepEqual(edits(page).at(-1), [name, value], "leaving the field sends what was typed");
    answer(page, properties);
    return pressed;
}

test("a button pressed while a typed value's answer comes gets its click: another row's, and the typed row's own", () => {
    for (const [name, target, properties] of [["Top", "Caption", listed("40")], ["BackColor", "BackColor", listed("8", "#FF0000")]]) {
        const page = open();
        typeAndPress(page, () => reset(page, target), { name, value: name === "Top" ? "40" : "#FF0000", properties });
        page.release();
        assert.deepEqual(edits(page).at(-1), [target, null], name);
    }
});

test("a list pressed while a typed value's answer comes is still the list pressed, and a field with choices opens its own", () => {
    for (const name of ["Align", "Font"]) {
        const page = open();
        const pressed = typeAndPress(page, () => page.field(name));
        page.release();
        isSame(page.field(name), pressed, name);
        isSame(page.document.activeElement, pressed, name);
        assert.equal(pressed.getAttribute("aria-expanded"), name === "Font" ? "true" : null, name);
    }
});

test("another field pressed while a typed value's answer comes is the field that takes what is typed next, where the caret is", () => {
    const page = open();
    const pressed = typeAndPress(page, () => page.field("Caption"));
    pressed.setSelectionRange(1, 1);
    page.release();
    answer(page, listed("40"));
    isSame(page.document.activeElement, pressed);
    page.type("l");
    assert.equal(page.field("Caption").value, "Glo");
    assert.equal(page.field("Top").value, "40");
});

test("an answer that waited for an open list leaves the button that closed it to be clicked", async () => {
    const page = open();
    page.field("Font").focus();
    page.click(page.field("Font"));
    page.send(listed("40"));
    page.press(reset(page, "Caption"));
    await new Promise(setImmediate);
    assert.equal(page.field("Top").value, "40", "what waited is drawn");
    page.release();
    assert.deepEqual(edits(page).at(-1), ["Caption", null]);
});

test("the keyboard stays on a button an answer keeps, and goes to its row's field when the answer takes the button away", () => {
    const page = open();
    reset(page, "BackColor").focus();
    page.send(listed("40"));
    isSame(page.document.activeElement, reset(page, "BackColor"));

    reset(page, "Top").focus();
    page.send(listed("8"));
    isSame(page.document.activeElement, page.field("Top"));
});

test("a value the platform refused goes back into the row's field, which stays", () => {
    const page = open();
    const pressed = typeAndPress(page, () => page.field("Caption"), { value: "abc", properties: listed("8") });
    page.release();
    assert.equal(page.field("Top").value, "8");
    isSame(page.field("Caption"), pressed);
});

test("an event's button, a bar's button, a tool and an error's line each keep a click that an answer comes under", () => {
    for (const [tab, target, send, done] of [
        ["events", page => page.one(".more"), events(true), page => assert.deepEqual(last(page, "handler"), { type: "handler", control: id("cmdOK"), event: "Click" })],
        ["category", page => page.one(".toolbar").querySelector("button"), platform, page => assert.equal(last(page, "edit").action.kind, "delete")],
        ["category", page => page.one(".tool"), tools, page => assert.equal(page.one(".tool").getAttribute("aria-pressed"), "true")],
        ["category", page => page.one(".link"), picture(2, [error]), page => assert.deepEqual(last(page, "openText"), { type: "openText", at: error.range.start })],
    ]) {
        const page = open(tab);
        page.press(target(page));
        page.send(send);
        page.release();
        done(page);
    }
});

test("an answer leaves the choices of the Control list as they are, so that the open list is the same", () => {
    const page = open();
    const list = page.one("#control-list");
    const options = [...list.options];
    page.send(picture(2));
    assert.ok(list.options.length === 3 && list.options.every((option, at) => option === options[at]));
    assert.equal(list.value, "cmdOK");
});
