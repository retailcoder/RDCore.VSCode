// The dialog of a list's items: what its table does (out/designerItems.js), the dialog on the built page (support/page.mjs), and with the editor the OK that
// waits for the platform (support/designer.mjs): node --test test/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { button, openDesigner } from "./support/designer.mjs";
import { loadPage } from "./support/page.mjs";

const { canShowTable, cellValue, copied, moved, pasted, sameItems, sameTable, withCell, withPasted } = createRequire(import.meta.url)("../out/designerItems.js");

const column = (name, value = null, editor = "text", more = {}) => ({ name, category: "", description: `${name}.`, value, isDefault: true, editor, choices: [], isReadOnly: false, ...more });
const columns = [column("Text", ""), column("Value"), column("Name"), column("Tag")];
const item = (from, values) => ({ from, level: 0, values: { Text: "", Value: null, Name: null, Tag: null, ...values } });
const table = (rows, more = {}) => ({ columns, rows, maxLevel: 0, note: null, ...more });
const trees = () => [item(0, { Text: "Oak", Value: "012", Name: "oak" }), item(1, { Text: "Pine", Value: "", Tag: "evergreen" }), item(2, { Text: "Elm\r\nwych" })];
const texts = items => items.map(one => one.values.Text);
const froms = items => items.map(one => one.from);

test("a table is shown for columns it has a field for, or that can't be changed, and for items that are under no other", () => {
    assert.ok(canShowTable(table([])));
    for (const [more, shows] of [
        [{ columns: [column("Width", "0", "number")] }, true],
        [{ columns: [column("Icon", null, "picture")] }, false],
        [{ columns: [column("Kind", null, "choice")] }, false],
        [{ columns: [column("Text", ""), column("Icon", null, "picture", { isReadOnly: true }), column("Path", null, "none")] }, true],
        [{ maxLevel: 1 }, false],
    ]) {
        assert.equal(canShowTable(table([], more)), shows, JSON.stringify(more));
    }
});

test("a field the user clears gives no value, never an empty one; an empty value stays only where it was read", () => {
    for (const [was, now] of [["12", "12"], ["", ""], [null, null], ["", "x"], [undefined, "x"], [undefined, undefined]]) {
        assert.equal(cellValue("", was, now), null, `${was} ${now}`);
    }
    // put back as it was read, or typed anew.
    assert.equal(cellValue("012", "012", "7"), "012");
    assert.equal(cellValue("12", "012", "012"), "12");
    const [, pine] = trees();
    // the field beside it is changed: the empty value nobody touched goes back as it came.
    assert.deepEqual(withCell(pine, columns[0], "Fir", trees()).values, { Text: "Fir", Value: "", Name: null, Tag: "evergreen" });
});

test("a line break shows as a mark, and is one again in what had one; a mark typed elsewhere is a mark", () => {
    assert.equal(cellValue("Elm↵wych", "Elm\r\nwych", "Elm\r\nwych"), "Elm\r\nwych");
    assert.equal(cellValue("Elm↵wych!", "Elm\r\nwych", "Elm\r\nwych"), "Elm\nwych!");
    assert.equal(cellValue("a↵b", "ab", "ab"), "a↵b");
});

test("an item moves past one other and stops at the ends, keeping its number", () => {
    assert.deepEqual(froms(moved(trees(), 0, 1)), [1, 0, 2]);
    assert.deepEqual(froms(moved(trees(), 2, -1)), [0, 2, 1]);
    for (const [at, by] of [[0, -1], [2, 1], [3, -1]]) {
        assert.equal(moved(trees(), at, by), undefined, `${at} ${by}`);
    }
});

test("pasted text is rows and fields as a worksheet copies them, and a last line end adds none", () => {
    for (const [text, rows] of [
        ["a\nb\n", [["a"], ["b"]]],
        ["a\r\nb\r\n", [["a"], ["b"]]],
        ["a\rb", [["a"], ["b"]]],
        ["a\n\nb", [["a"], [""], ["b"]]],
        ["a\nb\n\n\n", [["a"], ["b"]]],
        ["a\n\t\n", [["a"]]],
        ["\r\n\r\n", []],
        ["a\t1\nb\t\n", [["a", "1"], ["b", ""]]],
        ["\t1", [["", "1"]]],
        ["\"two\nlines\"\t1\r\n\"say \"\"a\"\"\nb\"\r\n", [["two\nlines", "1"], ["say \"a\"\nb"]]],
        ["\"a\tb\"\tc", [["a\tb", "c"]]],
        // quotes that no worksheet put there stay.
        ["\"Oak\"\n\"Pine\"", [["\"Oak\""], ["\"Pine\""]]],
        ["\"open\nnext", [["\"open"], ["next"]]],
        ["5\" pipe\t2", [["5\" pipe", "2"]]],
        ["\"a\"b\tc", [["\"a\"b", "c"]]],
    ]) {
        assert.deepEqual(pasted(text), rows, JSON.stringify(text));
    }
});

test("pasted rows are new items after the current one, or in the place of one that shows nothing", () => {
    const rows = [["Ash", "1"], ["Yew"]];
    const after = withPasted(trees(), 0, columns, rows);
    assert.deepEqual([texts(after.items), froms(after.items), after.last], [["Oak", "Ash", "Yew", "Pine", "Elm\r\nwych"], [0, null, null, 1, 2], 2]);
    assert.deepEqual(after.items[1].values, { Text: "Ash", Value: "1" });
    // under the last item.
    assert.deepEqual(froms(withPasted(trees(), 3, columns, rows).items), [0, 1, 2, null, null]);
    const blank = [item(0, { Text: "Oak" }), item(1, { Value: "" }), item(2, { Text: "Elm" })];
    const inPlace = withPasted(blank, 1, columns, rows);
    assert.deepEqual([texts(inPlace.items), froms(inPlace.items), inPlace.last], [["Oak", "Ash", "Yew", "Elm"], [0, null, null, 2], 2]);
    // a column that can't be changed takes no field, and a field without a column is left out.
    const locked = [column("Text", ""), column("Path", null, "none"), column("Tag")];
    assert.deepEqual(withPasted([], 0, locked, [["a", "b", "c"]]).items[0].values, { Text: "a", Tag: "b" });
});

test("items are the same with the same numbers in the same order and the same values", () => {
    assert.ok(sameItems(trees(), trees()));
    assert.ok(sameTable(table(trees()), table(trees(), { note: "sorted" })));
    for (const [why, other] of [
        ["order", moved(trees(), 0, 1)], ["fewer", trees().slice(1)], ["number", trees().map(one => ({ ...one, from: null }))],
        ["empty for none", trees().map(one => ({ ...one, values: { ...one.values, Name: one.values.Name ?? "" } }))],
    ]) {
        assert.ok(!sameItems(trees(), other), why);
    }
    assert.ok(!sameTable(table(trees()), table(trees(), { columns: columns.slice(1) })));
});

test("copied rows paste back with their fields, the line breaks included", () => {
    const rows = [item(0, { Text: "two\nlines", Value: "1", Tag: "say \"a\"\nb" }), item(1, { Text: "Oak" })];
    assert.deepEqual(pasted(copied(rows, columns)), [["two\nlines", "1", "", "say \"a\"\nb"], ["Oak", "", "", ""]]);
});

const id = name => ({ name, index: null });
const control = name => ({
    control: name && id(name), className: name ? "ComboBox" : "Form", parent: null, page: null, bounds: { left: 8, top: 8, width: 80, height: 24 }, isShown: true,
    isContainer: false, canMove: true, canResize: true, pages: [], selectedPage: null, standIn: null,
});
const itemsProperty = (items, more = {}) => ({ ...column("Items", ""), editor: "items", display: `${items?.rows.length} items`, items, ...more });

/** A page with cboTree selected, which has these properties. */
function open(properties, { canCode = true } = {}) {
    const page = loadPage();
    page.send({ type: "platform", canEdit: true, canCode });
    page.send({ type: "shown", version: 1, result: { picture: { png: "", width: 300, height: 200, scale: 1 }, problem: null, errors: [], controls: [null, "cboTree"].map(control) } });
    page.click(page.box("cboTree"));
    page.send({ type: "properties", controls: [id("cboTree")], result: { properties, problem: null } });
    return page;
}

const more = page => page.row("Items").querySelector("button.more");
const dialog = page => page.one("dialog");
const lines = page => dialog(page).querySelector("tbody").querySelectorAll("tr");
const field = (page, line, at = 0) => lines(page)[line].querySelectorAll("input")[at];
const values = (page, at = 0) => lines(page).map(line => line.querySelectorAll("input")[at].value);
// a button by its words, or by the name a screen reader has for an icon.
const command = (page, text) => dialog(page).querySelectorAll("button").find(one => (one.getAttribute("aria-label") ?? one.textContent) === text);
const press = (page, text) => page.click(command(page, text));
const edits = page => page.posted.filter(({ type }) => type === "edit");
const focused = page => page.document.activeElement;
// an element is compared by itself: a failed assert.equal of two would print the whole page.
const is = (actual, expected, message) => assert.ok(actual === expected, message);
// what follows the closing of a dialog.
const closed = () => new Promise(resolve => setImmediate(resolve));

/** The dialog open on the trees. */
function dialogOn(rows = trees(), tableMore) {
    const page = open([itemsProperty(table(rows, tableMore))]);
    page.click(more(page));
    return page;
}

/** The field of a row, taken by a click, with its text typed over. */
function fill(page, line, at, text) {
    page.click(field(page, line, at));
    field(page, line, at).select();
    page.type(text);
}

test("the line of the items says how many there are, with a button that opens the table: its columns are the platform's", () => {
    const page = dialogOn();
    assert.equal(page.row("Items").querySelector(".value").textContent, "3 items");
    assert.equal(dialog(page).getAttribute("aria-label"), "itemsOf");
    assert.ok(dialog(page).open);
    assert.deepEqual(dialog(page).querySelectorAll("th[scope=\"col\"]").map(one => one.textContent), ["#", "Text", "Value", "Name", "Tag"]);
    assert.deepEqual(lines(page).map(line => line.querySelector("th").textContent), ["1", "2", "3", "*"]);
    assert.deepEqual(values(page), ["Oak", "Pine", "Elm↵wych", ""]);
    assert.equal(field(page, 0, 1).getAttribute("aria-label"), "cellOf");
    assert.equal(field(page, 3, 1).getAttribute("aria-label"), "newCell");
    is(focused(page), field(page, 0));
});

test("an editor the view doesn't know, a column it has no field for, or items under others show the value only", () => {
    const icons = table(trees(), { columns: [column("Icon", null, "picture")] });
    for (const property of [
        itemsProperty(table(trees(), { columns: icons.columns })),
        itemsProperty(table(trees(), { maxLevel: 1 })),
        itemsProperty(null, { value: null, display: "3 items", isReadOnly: true }),
        itemsProperty(undefined, { editor: "sides", display: "3 items" }),
    ]) {
        const page = open([property]);
        is(more(page), null, JSON.stringify(property));
        is(page.row("Items").querySelector("input"), null);
    }
});

test("typing in the row with the star makes an item of it, Enter goes to the next one, and OK sends the whole list", async () => {
    const page = dialogOn([]);
    page.type("Oak");
    page.key("Enter");
    page.type("Pine");
    assert.deepEqual(lines(page).map(line => line.querySelector("th").textContent), ["1", "2", "*"]);
    press(page, "ok");
    const [sent] = edits(page);
    assert.deepEqual(sent.action, {
        kind: "set", controls: [id("cboTree")], property: "Items", value: null,
        items: [{ from: null, level: 0, values: { Text: "Oak" } }, { from: null, level: 0, values: { Text: "Pine" } }],
    });
    assert.deepEqual(sent.was.rows, []);
    // the answer is waited for.
    assert.ok(dialog(page).open);
    page.key("Escape");
    press(page, "cancel");
    press(page, "ok");
    assert.ok(dialog(page).open);
    assert.equal(edits(page).length, 1);
    page.send({ type: "edited", id: sent.id, version: 2, select: [id("cboTree")], problem: null });
    is(dialog(page), null);
    await closed();
    is(focused(page), more(page));
});

test("Enter and the arrows go down the same column and stop under the last item", () => {
    const page = dialogOn();
    page.click(field(page, 0, 1));
    for (const [key, line] of [["ArrowDown", 1], ["Enter", 2], ["ArrowDown", 3], ["ArrowDown", 3], ["ArrowUp", 2]]) {
        page.key(key);
        is(focused(page), field(page, line, 1), key);
    }
});

test("Alt and an arrow move the row, Ctrl+Delete deletes it, and the buttons do the same", () => {
    const page = dialogOn();
    const button = text => command(page, text);
    const offered = () => ["moveUp", "moveDown", "deleteItem"].map(text => !button(text).disabled);
    // one bar of icons, each with its name for a screen reader, and its name and key for a tooltip.
    const bar = dialog(page).querySelector("[role=\"toolbar\"]");
    assert.equal(bar.getAttribute("aria-label"), "itemCommands");
    assert.deepEqual(bar.querySelectorAll("button").map(one => [one.getAttribute("aria-label"), one.getAttribute("title"), one.textContent]),
        [["moveUp", "moveUpTip", ""], ["moveDown", "moveDownTip", ""], ["deleteItem", "deleteItemTip", ""]]);
    assert.ok(bar.querySelectorAll("button").every(one => one.querySelector("svg").getAttribute("aria-hidden") === "true"));
    assert.deepEqual(offered(), [false, true, true]);
    page.key("ArrowDown", { altKey: true });
    assert.deepEqual(values(page), ["Pine", "Oak", "Elm↵wych", ""]);
    is(focused(page), field(page, 1));
    // the button keeps the keyboard, at the end too, and is disabled once it loses it.
    press(page, "moveDown");
    assert.deepEqual(values(page), ["Pine", "Elm↵wych", "Oak", ""]);
    assert.deepEqual(offered(), [true, true, true]);
    is(focused(page), button("moveDown"));
    press(page, "moveUp");
    is(focused(page), button("moveUp"));
    page.click(field(page, 1));
    page.key("Delete", { ctrlKey: true });
    assert.deepEqual(values(page), ["Pine", "Elm↵wych", ""]);
    press(page, "deleteItem");
    assert.deepEqual(values(page), ["Pine", ""]);
    page.click(field(page, 0));
    press(page, "deleteItem");
    assert.deepEqual(values(page), [""]);
    page.click(field(page, 0));
    assert.deepEqual(offered(), [false, false, false]);
    page.key("Delete", { ctrlKey: true });
    page.key("Enter", { ctrlKey: true });
    assert.deepEqual(edits(page)[0].action.items, []);
});

test("a button of the bar pressed once more than it can go does nothing and keeps the keyboard, until the keyboard leaves it", () => {
    // what a key does in a browser: it clicks the button that has the keyboard, and Space is typed over the text of a field.
    const hit = (page, key) => {
        const at = focused(page);
        if (at.fire("keydown", { key }).defaultPrevented) {
            return;
        }
        if (at.tagName === "BUTTON") {
            assert.ok(!at.disabled, "a disabled button has the keyboard");
            at.fire("click", { detail: 0 });
        } else if (key === " ") {
            page.type(" ");
        }
    };
    for (const [text, from, times, left] of [
        ["moveUp", 2, 3, ["Elm↵wych", "Oak", "Pine", ""]],
        ["moveDown", 0, 3, ["Pine", "Elm↵wych", "Oak", ""]],
        ["deleteItem", 1, 3, ["Oak", ""]],
        ["deleteItem", 0, 4, [""]],
    ]) {
        for (const key of [" ", "Enter"]) {
            const page = dialogOn();
            const button = command(page, text);
            page.click(field(page, from, 1));
            button.focus();
            for (let time = 0; time < times; time++) {
                hit(page, key);
                is(focused(page), button, `${text} ${time}`);
            }
            assert.deepEqual(values(page), left);
            // another window's turn is no reason to lose the keyboard.
            page.leaveWindow();
            assert.ok(!button.disabled);
            command(page, "ok").focus();
            assert.ok(button.disabled, text);
        }
    }
});

test("Cancel, Escape, and OK with nothing changed send nothing, and the keyboard goes back to the button", async () => {
    for (const close of [
        page => press(page, "cancel"),
        page => page.key("Escape"),
        page => press(page, "ok"),
        page => (fill(page, 0, 0, "Ash"), fill(page, 0, 0, "Oak"), page.key("Enter", { ctrlKey: true })),
        page => (fill(page, 0, 0, "Ash"), page.key("Escape")),
    ]) {
        const page = dialogOn();
        close(page);
        is(dialog(page), null, close.toString());
        assert.deepEqual(edits(page), []);
        await closed();
        is(focused(page), more(page));
    }
});

test("Escape in the dialog is the dialog's, also with a tool of the toolbox chosen", () => {
    const page = open([itemsProperty(table(trees()))]);
    page.send({ type: "toolbox", classes: [{ className: "CommandButton", label: "Button", group: "Common", width: 80, height: 24 }] });
    page.click(page.one(".tool"));
    page.click(more(page));
    page.key("Escape");
    is(dialog(page), null);
});

test("a cleared field is sent as null, and an empty value that wasn't touched as it was", () => {
    const page = dialogOn();
    for (const [line, at] of [[0, 1], [0, 2]]) {
        page.click(field(page, line, at));
        field(page, line, at).select();
        page.type("");
    }
    press(page, "ok");
    const [oak, pine] = edits(page)[0].action.items;
    assert.deepEqual(oak.values, { Text: "Oak", Value: null, Name: null, Tag: null });
    assert.deepEqual(pine.values, { Text: "Pine", Value: "", Name: null, Tag: "evergreen" });
});

test("ten pasted lines are ten items after the current one, and a worksheet's two columns fill Text and Value", () => {
    const page = dialogOn();
    const ten = Array.from({ length: 10 }, (_, at) => `t${at}\t${at}`).join("\r\n") + "\r\n";
    page.paste(ten);
    assert.deepEqual(values(page).slice(0, 4), ["Oak", "t0", "t1", "t2"]);
    assert.equal(lines(page).length, 14);
    is(focused(page), field(page, 10));
    press(page, "ok");
    const { items } = edits(page)[0].action;
    assert.deepEqual(froms(items), [0, ...Array(10).fill(null), 1, 2]);
    assert.deepEqual(items[10].values, { Text: "t9", Value: "9" });
});

test("a paste in another column than Text fills it downwards, with those to its right, and past the last item makes new ones", () => {
    const page = dialogOn();
    page.click(field(page, 1, 1));
    page.paste("10\tpine\r\n\r\n30\r\n40\tfir\r\n\r\n\r\n");
    assert.deepEqual([values(page), values(page, 1), values(page, 2)], [["Oak", "Pine", "Elm↵wych", "", "", ""], ["012", "10", "", "30", "40", ""], ["oak", "pine", "", "", "fir", ""]]);
    is(focused(page), field(page, 4, 1));
    // lines that are all empty add nothing and clear nothing.
    page.paste("\r\n\r\n");
    press(page, "ok");
    const { items } = edits(page)[0].action;
    assert.deepEqual(froms(items), [0, 1, 2, null, null]);
    assert.deepEqual(items[2].values, { Text: "Elm\r\nwych", Value: null, Name: null, Tag: null });
    assert.deepEqual(items[4].values, { Value: "40", Name: "fir" });
});

test("a paste in Text makes new items after the current one, an empty line in the middle an empty one", () => {
    const page = dialogOn();
    page.paste("Ash\n\nYew\n\n\n");
    assert.deepEqual(values(page), ["Oak", "Ash", "", "Yew", "Pine", "Elm↵wych", ""]);
});

test("a single value pasted goes into the field where the selection is, a line break of its own staying one", () => {
    const page = dialogOn();
    fill(page, 0, 2, "ab");
    field(page, 0, 2).setSelectionRange(1, 1);
    page.paste("X\r\n");
    assert.equal(field(page, 0, 2).value, "aXb");
    page.click(field(page, 3));
    page.paste("\"two\nlines\"\r\n");
    assert.equal(field(page, 3).value, "two↵lines");
    assert.equal(lines(page).length, 5);
    // what has no line end is the field's to paste.
    page.click(field(page, 4));
    page.paste("Ash");
    press(page, "ok");
    const { items } = edits(page)[0].action;
    assert.deepEqual([items[0].values.Name, texts(items).slice(3)], ["aXb", ["two\nlines", "Ash"]]);
});

test("a refusal keeps the dialog, its reason and what was typed, offers to copy the rows, and OK asks again", () => {
    const page = dialogOn(trees(), { note: "sorted" });
    assert.equal(dialog(page).querySelector("p").textContent, "sorted");
    const copy = () => dialog(page).querySelectorAll("button").find(one => one.textContent === "copyRows");
    assert.ok(copy().hidden);
    fill(page, 1, 2, "OAK");
    press(page, "ok");
    page.send({ type: "edited", id: edits(page)[0].id, version: 1, select: [], problem: "Two items have the same name." });
    const refusal = dialog(page).querySelector(".refusal");
    assert.deepEqual([refusal.textContent, refusal.hidden, refusal.getAttribute("role")], ["Two items have the same name.", false, "alert"]);
    assert.equal(page.one(".problem").textContent, "");
    assert.equal(field(page, 1, 2).value, "OAK");
    assert.ok(!field(page, 1, 2).readOnly);
    page.click(copy());
    assert.equal(page.copied[0].split("\n")[1], "Pine\t\tOAK\tevergreen");
    fill(page, 1, 2, "pine");
    press(page, "ok");
    assert.equal(edits(page).length, 2);
    page.send({ type: "edited", id: edits(page)[1].id, version: 2, select: [], problem: null });
    is(dialog(page), null);
});

/** The user changes the form's text beside the designer. */
async function typedBeside(designer, change) {
    designer.type(form => (change(form), form));
    await designer.settle();
}

test("while the answer of OK is waited for, neither Escape nor Cancel closes the dialog, wherever the keyboard is", () => {
    const page = dialogOn();
    fill(page, 0, 0, "Ash");
    press(page, "ok");
    page.key("Escape");
    page.key("Escape");
    page.document.activeElement = page.document.body;
    page.key("Escape");
    page.key("Escape");
    press(page, "cancel");
    assert.ok(dialog(page)?.open);
    page.send({ type: "edited", id: edits(page)[0].id, version: 1, select: [], problem: "No." });
    assert.equal(field(page, 0).value, "Ash");
    page.key("Escape");
    is(dialog(page), null);
});

/** The designer on a form with a list, and its dialog open. */
async function editing(items = [{ Text: "Oak", Name: "oak" }, { Text: "Pine" }]) {
    const designer = await openDesigner([button("cboTree", 8, { items })]);
    const { page, settle } = designer;
    page.click(page.box("cboTree"));
    await settle();
    page.click(more(page));
    designer.sent = () => designer.asked.filter(({ method }) => method === "edit");
    designer.ok = async () => {
        press(page, "ok");
        await settle();
    };
    return designer;
}

test("OK is one edit of the text, and a refusal by the platform keeps the dialog", async () => {
    const designer = await editing();
    const { page } = designer;
    fill(page, 2, 0, "Elm");
    fill(page, 2, 2, "Oak");
    await designer.ok();
    assert.equal(dialog(page).querySelector(".refusal").textContent, "Two items have the same name.");
    fill(page, 2, 2, "elm");
    await designer.ok();
    is(dialog(page), null);
    assert.deepEqual(designer.control("cboTree").items.map(one => one.Text), ["Oak", "Pine", "Elm"]);
    assert.equal(designer.sent().length, 2);
    assert.deepEqual(designer.sent()[1].action.items.map(one => one.from), [0, 1, null]);
});

test("a text changed meanwhile that still has the same items takes the new ones", async () => {
    const designer = await editing();
    await typedBeside(designer, form => (form.controls[0].caption = "typed beside"));
    fill(designer.page, 0, 0, "Ash");
    await designer.ok();
    is(dialog(designer.page), null);
    assert.equal(designer.control("cboTree").caption, "typed beside");
    assert.equal(designer.control("cboTree").items[0].Text, "Ash");
});

test("items changed in the text meanwhile are not written over: the dialog stays, says so, and keeps what was typed", async () => {
    const designer = await editing();
    fill(designer.page, 0, 0, "Ash");
    await typedBeside(designer, form => form.controls[0].items.reverse());
    await designer.ok();
    assert.match(dialog(designer.page).querySelector(".refusal").textContent, /items changed/);
    assert.equal(field(designer.page, 0).value, "Ash");
    assert.deepEqual(designer.sent(), []);
    assert.deepEqual(designer.control("cboTree").items.map(one => one.Text), ["Pine", "Oak"]);
});

test("a text that changes while the edit is on its way has the items sent once, and the user asked to try again", async () => {
    const designer = await editing();
    fill(designer.page, 0, 0, "Ash");
    designer.hold("edit");
    await designer.ok();
    await typedBeside(designer, form => (form.controls[0].caption = "typed beside"));
    await designer.release("edit");
    assert.match(dialog(designer.page).querySelector(".refusal").textContent, /changing at the same time/);
    assert.equal(designer.sent().length, 1);
    assert.equal(designer.control("cboTree").items[0].Text, "Oak");
    await designer.ok();
    is(dialog(designer.page), null);
    assert.equal(designer.control("cboTree").items[0].Text, "Ash");
});

test("a text that changes while the items are read again sends nothing", async () => {
    const designer = await editing();
    fill(designer.page, 0, 0, "Ash");
    designer.hold("properties");
    await designer.ok();
    await typedBeside(designer, form => (form.controls[0].caption = "typed beside"));
    await designer.release("properties");
    assert.match(dialog(designer.page).querySelector(".refusal").textContent, /changing at the same time/);
    assert.deepEqual(designer.sent(), []);
});

test("a designer hidden and shown opens the dialog again, with what was typed, on the same cell, and OK goes on", async () => {
    const designer = await editing();
    fill(designer.page, 0, 0, "Ash");
    fill(designer.page, 2, 0, "Elm");
    designer.page.click(field(designer.page, 1, 2));
    const title = dialog(designer.page).getAttribute("aria-label");
    const page = await designer.makeAgain();
    assert.equal(dialog(page).getAttribute("aria-label"), title);
    assert.deepEqual(values(page), ["Ash", "Pine", "Elm", ""]);
    is(focused(page), field(page, 1, 2));
    press(page, "ok");
    await designer.settle();
    is(dialog(page), null);
    assert.deepEqual(designer.control("cboTree").items.map(one => one.Text), ["Ash", "Pine", "Elm"]);
    await closed();
    is(focused(page), more(page));
    // what is closed stays closed.
    is(dialog(await designer.makeAgain()), null);
});

test("a dialog opened again still says why it was refused, and that the items changed in the text while it was hidden", async () => {
    const designer = await editing();
    fill(designer.page, 1, 2, "OAK");
    await designer.ok();
    let page = await designer.makeAgain();
    const refusal = () => dialog(page).querySelector(".refusal");
    assert.deepEqual([refusal().textContent, refusal().hidden], ["Two items have the same name.", false]);
    assert.ok(!command(page, "copyRows").hidden);
    await typedBeside(designer, form => form.controls[0].items.reverse());
    page = await designer.makeAgain();
    press(page, "ok");
    await designer.settle();
    assert.match(refusal().textContent, /items changed/);
    assert.equal(field(page, 1, 2).value, "OAK");
    assert.deepEqual(designer.control("cboTree").items.map(one => one.Text), ["Pine", "Oak"]);
});

test("a dialog opened again in a page without the keyboard takes it, on its cell, once VS Code gives it: not the control behind it", async () => {
    const designer = await editing();
    designer.page.click(field(designer.page, 1, 2));
    const page = await designer.makeAgain({ focused: false });
    is(focused(page), page.document.body);
    page.takeFocus();
    is(focused(page), field(page, 1, 2));
});
