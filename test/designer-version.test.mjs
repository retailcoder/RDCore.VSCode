// The version of the designer that the page was made for, as the platform hears it, over platforms that answer an older one as RDCore's does: node --test test/
import assert from "node:assert/strict";
import { test } from "node:test";
import { button, openDesigner } from "./support/designer.mjs";
import { open } from "./support/panels.mjs";

test("every request of the designer says its version", async () => {
    const designer = await openDesigner([button("cmdOne", 8), button("cmdTwo", 40)]);
    const { page, settle } = designer;
    page.click(page.box("cmdOne"));
    await settle();
    page.key("ArrowRight");
    await settle();
    const tab = name => page.click(page.all("[role=\"tab\"]").find(one => one.getAttribute("title") === name));
    tab("events");
    await settle();
    page.box("cmdOne").focus();
    page.key("Enter");
    await settle();
    tab("byName");
    await settle();
    page.fill("Name", "cmdNew");
    page.key("Enter");
    await settle();
    const panels = await open();
    await panels.drag("cmdFree", [190, 60]);
    const asked = [...designer.asked, ...panels.asked];
    assert.deepEqual([...new Set(asked.map(({ method }) => method))].sort(), ["drop", "edit", "events", "handler", "properties", "rename", "show", "toolbox"]);
    assert.deepEqual(asked.filter(({ designerVersion }) => designerVersion !== 5), []);
});

test("a list's items open as a table, and what is changed there is in the form", async () => {
    const designer = await open();
    const { page, settle } = designer;
    page.click(page.box("lstPlaces"));
    await settle();
    page.click(page.row("Items").querySelector("button.more"));
    const dialog = page.one("dialog");
    const fields = dialog.querySelector("tbody").querySelectorAll("input");
    // the last row is the one that adds an item.
    assert.deepEqual(fields.map(({ value }) => value), ["Here", "There", ""]);
    fields[1].focus();
    fields[1].select();
    page.type("Elsewhere");
    page.click(dialog.querySelector(".primary"));
    await settle();
    assert.match(designer.text, /Name="lstPlaces" Items="Here\|Elsewhere"/);
});

test("each side of a control's Anchor is a switch, and the last one turned off is no side", async () => {
    const designer = await open();
    const { page, settle } = designer;
    page.click(page.box("cmdFree"));
    await settle();
    const switches = () => page.row("Anchor").querySelectorAll(".side-switch");
    const pressed = () => switches().map(one => `${one.getAttribute("aria-label")} ${one.getAttribute("aria-pressed")}`);
    const written = () => designer.text.match(/Name="cmdFree".*?Anchor="([^"]*)"/)?.[1];
    const turn = index => page.click(switches()[index]);
    assert.deepEqual(pressed(), ["Left true", "Top true", "Right false", "Bottom false"]);
    turn(2);
    await settle();
    assert.deepEqual([written(), pressed()], ["Left, Top, Right", ["Left true", "Top true", "Right true", "Bottom false"]]);
    // two before the platform answers.
    turn(0);
    turn(1);
    await settle();
    assert.equal(written(), "Right");
    turn(2);
    await settle();
    assert.deepEqual([written(), pressed()], ["None", ["Left false", "Top false", "Right false", "Bottom false"]]);
});

test("where the controls selected hold on to other sides, no switch is on or off, and the one turned on is their only side", async () => {
    const designer = await open();
    const { page, settle } = designer;
    designer.text = designer.text.replace('Name="txtFree"', 'Name="txtFree" Anchor="Bottom"');
    await settle();
    page.click(page.box("cmdFree"));
    page.click(page.box("txtFree"), { ctrlKey: true });
    await settle();
    const switches = page.row("Anchor").querySelectorAll(".side-switch");
    assert.deepEqual(switches.map(one => one.getAttribute("aria-pressed")), ["mixed", "mixed", "mixed", "mixed"]);
    page.click(switches[2]);
    await settle();
    assert.deepEqual([...designer.text.matchAll(/Name="(?:cmd|txt)Free".*?Anchor="([^"]*)"/g)].map(([, sides]) => sides), ["Right", "Right"]);
});
