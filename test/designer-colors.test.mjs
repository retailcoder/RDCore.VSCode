// The list and the picker of a color property, on the page as it is built (dist/designer.js): node --test test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadPage } from "./support/page.mjs";

const Names = ["Window", "WindowFrame", "MenuText", "WindowText", "Highlight", "HighlightText"];
const id = name => ({ name, index: null });
const control = name => ({
    control: name && id(name), className: name ? "TextBox" : "Form", parent: null, page: null, bounds: { left: 8, top: 8, width: 80, height: 24 }, isShown: true,
    isContainer: false, canMove: true, canResize: true, pages: [], selectedPage: null, standIn: null,
});
const color = (value, more) => ({
    name: "BackColor", category: "Appearance", description: "", value, isDefault: false, editor: "color", choices: Names.map(name => ({ value: name, label: name })), isReadOnly: false, ...more,
});

/** A page with a control selected, whose one property is a color. */
function open(value, more) {
    const page = loadPage();
    page.send({ type: "platform", canEdit: true, canCode: true });
    page.send({ type: "shown", version: 1, result: { picture: { png: "", width: 300, height: 200, scale: 1 }, problem: null, errors: [], controls: [null, "txtName", "txtCity"].map(control) } });
    page.click(page.box("txtName"));
    answer(page, value, more);
    return page;
}

const answer = (page, value, more, name = "txtName") => page.send({ type: "properties", controls: [id(name)], result: { properties: [color(value, more)], problem: null } });
const entry = page => page.one(".combo").querySelector("input");
const arrow = page => page.one(".arrow");
const list = page => page.one("[role=\"listbox\"][id=\"choices-BackColor\"]");
const options = page => (list(page).hidden ? null : list(page).children.map(option => option.textContent));
const active = page => {
    const at = entry(page).getAttribute("aria-activedescendant");
    const marked = list(page).children.filter(option => option.getAttribute("aria-selected") === "true");
    assert.deepEqual(marked.map(option => option.id), at === null ? [] : [at]);
    return marked[0]?.textContent;
};
const swatch = page => page.one(".swatch");
const sets = page => page.posted.filter(({ type }) => type === "edit").map(({ action }) => action.value);
const settle = () => new Promise(done => setImmediate(done));
const keys = (page, ...all) => all.forEach(key => page.key(key));

test("the list opened over a color has every color, and the one it has now is the active one", () => {
    const ways = { arrow: page => page.click(arrow(page)), click: page => page.click(entry(page)), "Alt+Down": page => (entry(page).focus(), page.key("ArrowDown", { altKey: true })) };
    for (const [way, act] of Object.entries(ways)) {
        const page = open("WindowText");
        assert.equal(options(page), null);
        act(page);
        assert.deepEqual([options(page), active(page), entry(page).getAttribute("aria-expanded")], [Names, "WindowText", "true"], way);
        assert.ok(page.document.activeElement === entry(page), way);
        assert.deepEqual(sets(page), [], way);
    }
});

test("typing in the open list filters it, a text no color has lists them all, and so does an empty field", () => {
    const page = open("WindowText");
    page.click(arrow(page));
    page.type("high");
    assert.deepEqual([options(page), active(page)], [["Highlight", "HighlightText"], "Highlight"]);
    page.type("x");
    assert.deepEqual([options(page), active(page)], [Names, undefined]);
    entry(page).select();
    page.type("text");
    assert.deepEqual(options(page), ["MenuText", "WindowText", "HighlightText"]);
    entry(page).select();
    page.type("");
    assert.deepEqual([options(page), active(page)], [Names, undefined]);
});

test("Escape closes the list and brings the value back, and leaving the field then sets nothing", () => {
    const page = open("WindowText");
    page.click(arrow(page));
    page.type("high");
    page.key("Escape");
    assert.deepEqual([options(page), entry(page).value, entry(page).getAttribute("aria-expanded")], [null, "WindowText", "false"]);
    page.box("txtName").focus();
    assert.deepEqual(sets(page), []);
});

test("the arrows go through the list and stop at its ends, and Enter takes the active color", () => {
    const page = open("WindowText");
    page.click(arrow(page));
    keys(page, "ArrowDown", "ArrowDown", "ArrowDown");
    assert.deepEqual([active(page), entry(page).value], ["HighlightText", "WindowText"]);
    keys(page, "ArrowUp", "Enter");
    assert.deepEqual([sets(page), entry(page).value, options(page)], [["Highlight"], "Highlight", null]);
    page.box("txtName").focus();
    assert.deepEqual(sets(page), ["Highlight"]);
});

test("a click takes a color of the list, filtered or not, and the current one sets nothing", () => {
    for (const [typed, name, set] of [["", "MenuText", ["MenuText"]], ["high", "HighlightText", ["HighlightText"]], ["", "WindowText", []]]) {
        const page = open("WindowText");
        page.click(arrow(page));
        page.type(typed);
        page.click(list(page).children.find(option => option.textContent === name));
        assert.deepEqual([sets(page), entry(page).value, options(page)], [set, name, null]);
    }
});

test("a color that isn't in the list is set by Enter, and by leaving the field, once", () => {
    for (const act of [page => page.key("Enter"), page => page.box("txtName").focus()]) {
        const page = open("WindowText");
        page.click(entry(page));
        page.type("#12AB34");
        act(page);
        page.box("txtName").focus();
        assert.deepEqual(sets(page), ["#12AB34"]);
    }
});

test("a color typed in full is that color whatever its case, though others begin with it", () => {
    const page = open("MenuText");
    page.click(entry(page));
    page.type("window");
    page.key("Enter");
    assert.deepEqual(sets(page), ["Window"]);
});

test("an answer that comes while the list is open leaves it and what is typed, and shows once the user is done", async () => {
    const page = open("WindowText");
    page.click(arrow(page));
    page.type("high");
    const field = entry(page);
    answer(page, "MenuText");
    await settle();
    assert.ok(entry(page) === field);
    assert.deepEqual([field.value, options(page)], ["high", ["Highlight", "HighlightText"]]);
    page.key("Escape");
    await settle();
    assert.deepEqual([entry(page).value, options(page)], ["MenuText", null]);
    assert.ok(page.document.activeElement === entry(page));
});

test("another control selected while the list is open has its own list, and nothing is set", () => {
    const page = open("WindowText");
    page.click(arrow(page));
    page.type("high");
    page.send({ type: "select", control: id("txtCity") });
    answer(page, "Window", {}, "txtCity");
    assert.deepEqual([entry(page).value, options(page), sets(page)], ["Window", null, []]);
});

test("a window that loses the keyboard closes the list and keeps what is typed", async () => {
    const page = open("WindowText");
    page.click(arrow(page));
    page.type("#12AB");
    page.leaveWindow();
    await settle();
    assert.deepEqual([entry(page).value, options(page), sets(page)], ["#12AB", null, []]);
    page.type("34");
    page.key("Enter");
    assert.deepEqual(sets(page), ["#12AB34"]);
});

test("a swatch shows a color given by its value, and says that a named one isn't known", () => {
    for (const [value, shown, unknown] of [["#F0A0b0", "#f0a0b0", false], ["Window", "#fffffe", true], ["#F0A", "#fffffe", true]]) {
        const square = swatch(open(value));
        assert.deepEqual([square.getAttribute("type"), square.value, square.classList.contains("unknown"), square.getAttribute("aria-label")], ["color", shown, unknown, "pickColor"]);
    }
});

test("a color that can't be changed has its swatch without a picker, and controls that differ have none", () => {
    const fixed = open("#F0F0F0", { isReadOnly: true });
    assert.deepEqual([swatch(fixed).tagName, swatch(fixed).getAttribute("role"), swatch(fixed).getAttribute("aria-label"), swatch(fixed).style.backgroundColor], ["SPAN", "img", "colorOf", "#f0f0f0"]);
    assert.equal(fixed.one(".combo"), null);

    const several = open(null);
    assert.equal(swatch(several), null);
    several.click(arrow(several));
    assert.deepEqual([options(several), active(several)], [Names, undefined]);
    keys(several, "ArrowDown", "Enter");
    assert.deepEqual(sets(several), ["Window"]);
});

test("a use of the picker sets its last color once, and none when the color is the one it began with", async () => {
    const page = open("#F0F0F0");
    const square = swatch(page);
    page.click(square);
    page.pick(square, "#102030");
    // an answer during the picking doesn't take the picker away.
    answer(page, "#F0F0F0");
    await settle();
    assert.ok(swatch(page) === square);
    page.pick(square, "#a0b0c0");
    assert.deepEqual(sets(page), []);
    square.fire("change");
    assert.deepEqual(sets(page), ["#A0B0C0"]);

    const same = open("#F0F0F0");
    same.click(swatch(same));
    same.pick(swatch(same), "#102030");
    same.pick(swatch(same), "#f0f0f0");
    swatch(same).fire("change");
    assert.deepEqual(sets(same), []);
});

test("a click elsewhere on the page closes the picker and sets its color, once, and a window that loses the keyboard sets nothing", () => {
    const page = open("#F0F0F0");
    const square = swatch(page);
    page.click(square);
    page.pick(square, "#a0b0c0");
    page.leaveWindow();
    assert.deepEqual(sets(page), []);
    page.box("txtName").focus();
    square.fire("change");
    assert.deepEqual(sets(page), ["#A0B0C0"]);
});

test("white can be picked from a color the editor doesn't know, and a picker closed untouched sets nothing", () => {
    for (const [picked, set] of [["#ffffff", ["#FFFFFF"]], [undefined, []]]) {
        const page = open("Window");
        const square = swatch(page);
        page.click(square);
        // the browser says nothing of a color that is the one the picker has.
        if (picked && picked !== square.value) {
            page.pick(square, picked);
            square.fire("change");
        }
        page.box("txtName").focus();
        assert.deepEqual(sets(page), set);
    }
});

test("leaving a color's field leaves what is pressed in the list of properties where it is", async () => {
    for (const selector of [".swatch", ".reset"]) {
        const page = open("#F0F0F0");
        page.click(entry(page));
        const pressed = page.row("BackColor").querySelector(selector);
        page.press(pressed);
        await settle();
        assert.ok(page.row("BackColor").querySelector(selector) === pressed, selector);
        page.release();
    }
});

test("the keyboard stays on the swatch when its new color comes", () => {
    const page = open("#F0F0F0");
    page.click(swatch(page));
    page.pick(swatch(page), "#a0b0c0");
    swatch(page).fire("change");
    answer(page, "#A0B0C0");
    assert.ok(page.document.activeElement === swatch(page));
    assert.equal(swatch(page).value, "#a0b0c0");
});

test("a color that isn't the default has its button to reset it", () => {
    const page = open("#F0F0F0");
    page.click(page.row("BackColor").querySelector(".reset"));
    assert.deepEqual(sets(page), [null]);
    assert.equal(open("Window", { isDefault: true }).row("BackColor").querySelector(".reset"), null);
});
