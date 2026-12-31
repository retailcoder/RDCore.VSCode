// The panels beside the form designer's drawing: their widths, the three tabs, the events, and what is remembered. The page is the one built
// (support/page.mjs), and the editor the real one where a test needs it (support/designer.mjs): node --test test/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { button, openDesigner } from "./support/designer.mjs";
import { loadPage } from "./support/page.mjs";

const { DrawingRoom, PropertiesLimits, ToolboxLimits, fit } = createRequire(import.meta.url)("../out/panels.js");
const id = name => ({ name, index: null });
const control = name => ({
    control: name && id(name), className: name ? "CommandButton" : "Form", parent: null, page: null, bounds: { left: 8, top: 8, width: 80, height: 24 }, isShown: true,
    isContainer: false, canMove: true, canResize: true, pages: [], selectedPage: null, standIn: null,
});
const property = (name, category) => ({ name, category, description: `${name}.`, value: "1", isDefault: true, editor: "text", choices: [], isReadOnly: false });
const events = [["MouseDown"], ["Enter"], ["Click", { isDefault: true, isHandled: true }]].map(([name, more]) => ({ name, description: `${name}.`, isDefault: false, isHandled: false, ...more }));

/** A page of a platform that has it all, with cmdOK selected. */
function open({ width, panels = {}, canCode = true } = {}) {
    const page = loadPage({ width });
    page.send({ type: "panels", panels: { toolbox: 150, properties: 280, tab: "category", ...panels } });
    page.send({ type: "platform", canEdit: true, canCode });
    page.send({ type: "toolbox", classes: [{ className: "CommandButton", label: "Button", group: "Common", width: 80, height: 24 }] });
    page.send({ type: "shown", version: 1, result: { picture: { png: "", width: 300, height: 200, scale: 1 }, problem: null, errors: [], controls: [null, "cmdOK", "cmdTwo"].map(control) } });
    page.click(page.box("cmdOK"));
    page.send({ type: "properties", controls: [id("cmdOK")], result: { properties: [property("Top", "Position"), property("Tag", "Misc"), property("caption", "Appearance"), property("Width", "Position")], problem: null } });
    page.send({ type: "events", control: id("cmdOK"), result: { events, problem: null } });
    return page;
}

const toolbox = page => page.one(".toolbox");
const side = page => page.one(".side");
const border = (page, name) => page.all("[role=\"separator\"]").find(one => one.getAttribute("aria-label") === name);
const drag = (page, name, by) => {
    page.press(border(page, name));
    page.moveTo(by, 0);
    page.release();
};
const kept = page => page.posted.filter(({ type }) => type === "panels").map(({ panels }) => panels);
const tab = (page, name) => page.one(`#tab-${name}`);
const rows = page => page.all(".event").map(row => row.dataset.name);
const row = (page, name) => page.all(".event").find(one => one.dataset.name === name);
const handlers = page => page.posted.filter(({ type }) => type === "handler").map(({ control, event }) => [control?.name ?? null, event]);

test("the toolbox shows its icons only under the width of a name, which the tool then has for its tooltip and its screen-reader name", () => {
    const page = open();
    for (const [width, icons] of [[120, false], [119, true], [120, false]]) {
        page.send({ type: "panels", panels: { toolbox: width, properties: 280, tab: "category" } });
        assert.equal(toolbox(page).classList.contains("icons"), icons, `${width}`);
    }
    const tool = page.one(".tool");
    assert.equal(tool.getAttribute("aria-label"), "Button");
    assert.equal(tool.getAttribute("title").split("\n")[0], "Button");
    const group = toolbox(page).querySelector(".fold");
    assert.deepEqual([group.getAttribute("aria-label"), group.getAttribute("title")], ["Common", "Common"]);
});

test("a border dragged goes with the mouse, stops at the panel's limits, and is kept once, where it was let go", () => {
    for (const [name, panel, limits, element, grows] of [["toolboxWidth", "toolbox", ToolboxLimits, toolbox, 1], ["propertiesWidth", "properties", PropertiesLimits, side, -1]]) {
        const page = open();
        const before = Number.parseInt(element(page).style.width, 10);
        for (const [by, width] of [[10 * grows, before + 10], [1000 * grows, limits.most], [-1000 * grows, limits.least]]) {
            drag(page, name, by);
            assert.equal(element(page).style.width, `${width}px`);
            assert.deepEqual(kept(page).at(-1), { [panel]: width });
        }
        assert.equal(kept(page).length, 3);
        page.click(border(page, name));
        assert.equal(kept(page).length, 3, "a click moves nothing");
    }
});

test("a border moves with the arrows the way they point, and to its limits with Home and End, and says its width", () => {
    for (const [name, limits, wider, narrower] of [["toolboxWidth", ToolboxLimits, "ArrowRight", "ArrowLeft"], ["propertiesWidth", PropertiesLimits, "ArrowLeft", "ArrowRight"]]) {
        const page = open();
        const element = border(page, name);
        const width = () => Number(element.getAttribute("aria-valuenow"));
        assert.deepEqual([element.getAttribute("aria-valuemin"), element.getAttribute("aria-valuemax")], [String(limits.least), String(limits.most)]);
        element.focus();
        const start = width();
        page.key(wider);
        assert.ok(width() > start);
        page.key(narrower);
        assert.equal(width(), start);
        page.key("End");
        assert.equal(width(), limits.most);
        page.key(wider);
        assert.equal(width(), limits.most);
        page.key("Home");
        assert.equal(width(), limits.least);
    }
});

test("on a narrow editor the drawing keeps its room: the properties shrink, then the toolbox, each to its least", () => {
    const wanted = { toolbox: 150, properties: 400 };
    const [least, room] = [ToolboxLimits.least + PropertiesLimits.least, DrawingRoom];
    assert.deepEqual(fit(room + 550, wanted, true), wanted);
    assert.deepEqual(fit(room + 500, wanted, true), { toolbox: 150, properties: 350 });
    assert.deepEqual(fit(room + 300, wanted, true), { toolbox: 100, properties: PropertiesLimits.least });
    assert.deepEqual(fit(least, wanted, true), { toolbox: ToolboxLimits.least, properties: PropertiesLimits.least });
    assert.deepEqual(fit(room + 400, wanted, false), { toolbox: 0, properties: 400 });
});

test("a panel that a narrow editor shrank has its own width back in a wide one, and nothing is kept of it", () => {
    const page = open({ panels: { toolbox: 180, properties: 400 } });
    page.resize(0);
    assert.deepEqual([toolbox(page).style.width, side(page).style.width], [`${ToolboxLimits.least}px`, `${PropertiesLimits.least}px`]);
    assert.ok(toolbox(page).classList.contains("icons"));
    page.resize(2000);
    assert.deepEqual([toolbox(page).style.width, side(page).style.width], ["180px", "400px"]);
    assert.deepEqual(kept(page), []);
});

test("the properties are in the platform's categories, or all by name with no category", () => {
    const page = open();
    const names = () => page.all(".property").map(one => one.dataset.name);
    assert.deepEqual(page.one(".properties").querySelectorAll(".fold").map(one => one.textContent), ["Position", "Misc", "Appearance"]);
    assert.deepEqual(names(), ["Top", "Width", "Tag", "caption"]);
    page.click(tab(page, "name"));
    assert.deepEqual(names(), ["caption", "Tag", "Top", "Width"]);
    assert.equal(page.one(".properties").querySelector(".fold"), null);
    page.click(tab(page, "category"));
    assert.deepEqual(names(), ["Top", "Width", "Tag", "caption"]);
});

test("each tab has its icon before its name, which is its tooltip and accessible name, the icon hidden from a screen reader", () => {
    const page = open();
    const paths = page.all("[role=\"tab\"]").map(one => {
        const [icon, name] = one.children;
        assert.deepEqual([icon.tagName, icon.getAttribute("aria-hidden"), name.textContent], ["SVG", "true", one.getAttribute("title")]);
        assert.equal(one.getAttribute("aria-label"), name.textContent);
        return icon.querySelector("path").getAttribute("d");
    });
    assert.deepEqual(page.all("[role=\"tab\"]").map(one => one.getAttribute("title")), ["byCategory", "byName", "events"]);
    assert.equal(new Set(paths).size, 3);
});

test("the tabs show their icons alone while the three names don't all fit whole, and the names again once they do", () => {
    const page = open();
    const row = page.one(".tabs");
    // a layout: the row's content is as wide as its names, or as its icons once the names are gone.
    let room = 300;
    let names = 250;
    Object.defineProperties(row, {
        clientWidth: { get: () => room },
        scrollWidth: { get: () => Math.max(room, row.classList.contains("icons") ? 80 : names) },
    });
    for (const [width, icons] of [[300, false], [249, true], [220, true], [250, false], [200, true], [480, false]]) {
        room = width;
        page.resized(row);
        assert.equal(row.classList.contains("icons"), icons, `${width}`);
    }
});

test("an Events tab that comes or goes is counted among the names that have to fit", () => {
    const page = open({ canCode: false });
    const row = page.one(".tabs");
    Object.defineProperties(row, {
        clientWidth: { get: () => 200 },
        scrollWidth: { get: () => (row.classList.contains("icons") || tab(page, "events").hidden ? 200 : 250) },
    });
    for (const [canCode, icons] of [[true, true], [false, false], [true, true]]) {
        page.send({ type: "platform", canEdit: true, canCode });
        assert.equal(row.classList.contains("icons"), icons, `${canCode}`);
    }
});

test("the tabs follow the arrows, Home and End, and one of them is a stop of the Tab key", () => {
    const page = open();
    tab(page, "category").focus();
    for (const [key, name] of [["ArrowRight", "name"], ["ArrowRight", "events"], ["ArrowRight", "category"], ["ArrowLeft", "events"], ["Home", "category"], ["End", "events"]]) {
        page.key(key);
        assert.equal(page.document.activeElement, tab(page, name), key);
        const chosen = page.all("[role=\"tab\"]").filter(one => one.getAttribute("aria-selected") === "true");
        assert.deepEqual(chosen, [tab(page, name)]);
        assert.deepEqual(page.all("[role=\"tab\"]").filter(one => one.tabIndex === 0), chosen);
        assert.equal(page.one("[role=\"tabpanel\"]").getAttribute("aria-labelledby"), `tab-${name}`);
        assert.deepEqual(kept(page).at(-1), { tab: name });
    }
});

test("the control list stays above each of the tabs, and says how many controls are selected", () => {
    const page = open();
    for (const name of ["category", "name", "events"]) {
        page.click(tab(page, name));
        const [first] = side(page).children;
        assert.ok(first.contains(page.one("#control-list")));
        assert.equal(page.one("#control-list").value, "cmdOK");
    }
    page.click(page.box("cmdTwo"), { ctrlKey: true });
    const list = page.one("#control-list");
    assert.equal(list.options[list.selectedIndex].textContent, "severalControls");
    page.click(page.box("cmdTwo"));
    assert.deepEqual([list.value, list.options.length], ["cmdTwo", 3]);
});

test("the events are by name, and a handled one says so to a screen reader, as the default one does", () => {
    const page = open({ panels: { tab: "events" } });
    assert.deepEqual(rows(page), ["Click", "Enter", "MouseDown"]);
    assert.deepEqual(page.all(".event").map(one => one.getAttribute("aria-label")), ["Click, defaultSpoken, handled", "Enter", "MouseDown"]);
    assert.deepEqual(page.all(".event").map(one => one.classList.contains("handled")), [true, false, false]);
    assert.deepEqual(page.all(".event").map(one => one.querySelector(".more").getAttribute("aria-label")), ["goToHandler", "writeHandler", "writeHandler"]);
});

test("the button of an event, a double-click on its row and Enter there go to its handler, there or not", () => {
    for (const name of ["Click", "Enter"]) {
        const page = open({ panels: { tab: "events" } });
        page.click(row(page, name).querySelector(".more"));
        page.click(row(page, name));
        assert.deepEqual(handlers(page), [["cmdOK", name]], "a click on the row only selects it");
        row(page, name).fire("dblclick");
        page.key("Enter");
        assert.deepEqual(handlers(page), Array(3).fill(["cmdOK", name]));
    }
});

test("a double-click on the button of an event asks for its handler once", () => {
    const page = open({ panels: { tab: "events" } });
    const more = row(page, "Enter").querySelector(".more");
    page.click(more, { detail: 1 });
    page.click(more, { detail: 2 });
    more.fire("dblclick");
    assert.deepEqual(handlers(page), [["cmdOK", "Enter"]]);
});

test("the keys go from event to event, with one row a stop of the Tab key, and its event described", () => {
    const page = open({ panels: { tab: "events" } });
    const stops = () => page.all(".event").filter(one => one.tabIndex === 0).map(one => one.dataset.name);
    assert.deepEqual(stops(), ["Click"]);
    row(page, "Click").focus();
    for (const [key, name] of [["ArrowDown", "Enter"], ["End", "MouseDown"], ["ArrowUp", "Enter"], ["Home", "Click"], ["m", "MouseDown"]]) {
        page.key(key);
        assert.equal(page.document.activeElement, row(page, name), key);
        assert.deepEqual(stops(), [name]);
        assert.equal(page.one("#event-description").textContent, `${name}.`);
    }
});

test("with several controls selected the events ask for one, and come back with it", async () => {
    const designer = await openDesigner([button("cmdOK", 8), button("cmdTwo", 40)]);
    const { page } = designer;
    page.click(tab(page, "events"));
    page.click(page.box("cmdOK"));
    page.click(page.box("cmdTwo"), { ctrlKey: true });
    await designer.settle();
    const note = page.one(".events").querySelector("[role=\"status\"]");
    assert.deepEqual([rows(page), note.textContent, note.hidden], [[], "oneControl", false]);
    page.click(page.box("cmdTwo"));
    await designer.settle();
    assert.deepEqual([rows(page), note.hidden], [["Click", "Enter", "MouseDown"], true]);
});

test("the events are asked for only while their tab shows in a visible panel, and choosing the tab asks", async () => {
    const designer = await openDesigner([button("cmdOK", 8)]);
    const { page, asked } = designer;
    const events = () => asked.filter(({ method }) => method === "events").length;
    page.click(page.box("cmdOK"));
    await designer.settle();
    for (let edit = 0; edit < 10; edit++) {
        await designer.writeHandler(`cmdOK_Enter${edit}`);
    }
    assert.equal(events(), 0);
    page.click(tab(page, "events"));
    await designer.settle();
    assert.equal(events(), 1);
    await designer.writeHandler("cmdOK_Click");
    assert.equal(events(), 2);
    page.click(tab(page, "category"));
    await designer.writeHandler("cmdOK_Exit");
    assert.equal(events(), 2);
    page.click(tab(page, "events"));
    await designer.settle();
    designer.hidePanel();
    await designer.writeHandler("cmdOK_MouseDown");
    assert.equal(events(), 3);
});

test("the control list has the chosen entry whole in its tooltip", () => {
    const page = open();
    assert.equal(page.one("#control-list").title, "cmdOK (CommandButton)");
    page.click(page.box("cmdTwo"), { ctrlKey: true });
    assert.equal(page.one("#control-list").title, "severalControls");
});

test("the marks follow a handler that is written and a rename, and the focus stays on the event", async () => {
    const designer = await openDesigner([button("cmdOK", 8)]);
    const { page } = designer;
    const bold = () => page.all(".event").filter(one => one.classList.contains("handled")).map(one => one.dataset.name);
    page.click(page.box("cmdOK"));
    page.click(tab(page, "events"));
    await designer.settle();
    row(page, "Enter").querySelector(".more").focus();
    await designer.writeHandler("cmdOK_Enter");
    assert.deepEqual(bold(), ["Enter"]);
    assert.equal(page.document.activeElement, row(page, "Enter").querySelector(".more"));

    await designer.writeHandler("cmdSave_MouseDown");
    page.click(page.box("cmdOK"));
    page.key("F2");
    await designer.settle();
    designer.boxes.at(-1).enter("cmdSave");
    await designer.settle();
    assert.deepEqual(bold(), ["MouseDown"]);
});

test("the widths, the tab and the folded groups are there again in the next designer", async () => {
    const designer = await openDesigner([button("cmdOK", 8)]);
    const { page } = designer;
    drag(page, "toolboxWidth", -100);
    drag(page, "propertiesWidth", -50);
    page.click(page.one(".properties").querySelector(".fold"));
    page.click(tab(page, "name"));
    await designer.settle();

    const next = designer.openAnother();
    await designer.settle();
    assert.deepEqual([toolbox(next).style.width, side(next).style.width, tab(next, "name").getAttribute("aria-selected")], ["40px", "310px", "true"]);
    next.click(tab(next, "category"));
    assert.ok(next.one(".properties").querySelector(".content").hidden);
});

test("a platform that has no events shows the properties, and keeps the tab chosen for one that has", () => {
    const page = open({ canCode: false, panels: { tab: "events" } });
    assert.ok(tab(page, "events").hidden);
    assert.equal(tab(page, "category").getAttribute("aria-selected"), "true");
    assert.ok(page.row("Top"));
    assert.deepEqual(kept(page), []);
    page.send({ type: "platform", canEdit: true, canCode: true });
    assert.equal(tab(page, "events").getAttribute("aria-selected"), "true");
});
