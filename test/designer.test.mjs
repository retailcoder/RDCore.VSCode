// What the form designer reads of the platform's answers, as the extension and its page run it (out/designer.js, built by esbuild.mjs): node --test test/
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";

const { controlAt, designerVersion, fontToSet, keyOf, otherHalf, tabNumber, withControls, withFold, withPage } = createRequire(import.meta.url)("../out/designer.js");
const read = name => fs.readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
const json = name => JSON.parse(read(name));

const id = (name, index = null) => ({ name, index });
const range = (startLine, start, endLine, end) => ({ start: { line: startLine, character: start }, end: { line: endLine, character: end } });

test("the designer's version is the one the server announces, and 0 on a platform that has none", () => {
    assert.equal(designerVersion({ experimental: { designer: { version: 2 } } }), 2);
    for (const older of [undefined, {}, { experimental: null }, { experimental: { "hexide.chatTools": {} } }, { experimental: { designer: true } }]) {
        assert.equal(designerVersion(older), 0, JSON.stringify(older));
    }
});

test("a form's module and its document are found from each other, and another file has neither", () => {
    assert.equal(otherHalf("/lab/a.xaml.d/Main.rdform"), "/lab/a.xaml.d/Main.xaml");
    assert.equal(otherHalf("/lab/Main.XAML"), "/lab/Main.rdform");
    assert.equal(otherHalf("/lab/Main.xaml.bas"), undefined);
});

test("a position of the text is in the innermost control there, on its first and last characters too", () => {
    const frame = { control: id("fra"), range: range(1, 2, 4, 10) };
    const inner = { control: id("txt"), range: range(2, 4, 2, 30) };
    const unknown = { control: id("old") };
    // the order of the list is the drawing's, not the text's.
    for (const controls of [[frame, inner, unknown], [unknown, inner, frame]]) {
        const at = (line, character) => controlAt(controls, { line, character })?.control.name;
        assert.equal(at(1, 2), "fra");
        assert.equal(at(2, 3), "fra");
        assert.equal(at(2, 4), "txt");
        assert.equal(at(2, 30), "txt");
        assert.equal(at(2, 31), "fra");
        assert.equal(at(1, 1), undefined);
        assert.equal(at(4, 11), undefined);
    }
});

test("the elements of a control array are told apart, and each container keeps the last page chosen", () => {
    assert.notEqual(keyOf(id("opt", 0)), keyOf(id("opt", 1)));
    assert.equal(keyOf(id("opt")), "opt");
    assert.deepEqual(withPage([{ control: id("tab", 0), page: 1 }, { control: id("tab", 1), page: 2 }], id("tab", 0), 3),
        [{ control: id("tab", 1), page: 2 }, { control: id("tab", 0), page: 3 }]);
});

test("the designer is offered for a .xaml and never opens one by itself, and the package ships its page", () => {
    const [designer] = json("package.json").contributes.customEditors;
    assert.equal(designer.priority, "option");
    assert.deepEqual(designer.selector, [{ filenamePattern: "*.xaml" }]);
    const shipped = read(".vscodeignore").split(/\r?\n/);
    assert.ok(shipped.includes("!dist/designer.js") && shipped.includes("!dist/designer.css"));
});

test("folding a group adds it once to those folded, and opening it takes it out without touching the others", () => {
    assert.deepEqual(withFold(["toolbox/Common"], "properties/Font", true), ["toolbox/Common", "properties/Font"]);
    assert.deepEqual(withFold(["toolbox/Common", "properties/Font"], "toolbox/Common", true), ["properties/Font", "toolbox/Common"]);
    assert.deepEqual(withFold(["toolbox/Common", "properties/Font"], "toolbox/Common", false), ["properties/Font"]);
});

test("a font keeps its weight unless bold was changed, and then weighs as bold or normal", () => {
    const styles = { name: "Arial", size: 9, isItalic: false, isUnderline: false, isStrikethrough: false };
    const medium = { ...styles, weight: 500, isBold: false };
    const heavy = { ...styles, weight: 900, isBold: true };
    assert.equal(fontToSet(medium, { ...styles, name: "Tahoma", isBold: false }).weight, 500);
    assert.equal(fontToSet(heavy, { ...styles, isBold: true }).weight, 900);
    assert.equal(fontToSet(medium, { ...styles, isBold: true }).weight, 700);
    assert.equal(fontToSet(heavy, { ...styles, isBold: false }).weight, 400);
    // controls that differ have no font to keep a weight from.
    assert.deepEqual(fontToSet(null, { ...styles, isBold: true }), { ...styles, isBold: true, weight: 700 });
    assert.equal(fontToSet(null, { ...styles, isBold: false }).weight, 400);
});

test("the tab order shows a number for the controls the Tab key stops on, and nothing on a platform that says none", () => {
    assert.equal(tabNumber({ tabIndex: 0, isTabStop: true }), 0);
    assert.equal(tabNumber({ tabIndex: 3, isTabStop: false }), undefined);
    assert.equal(tabNumber({ tabIndex: null, isTabStop: true }), undefined);
    assert.equal(tabNumber({}), undefined);
});

test("each control a request names gets its other id, wherever the request has it, and the form has none", () => {
    const other = id("txt");
    const now = params => withControls(params, control => (control.name === "opt" ? { ...control, name: "choice" } : control));
    const edit = action => now({ text: "a", action }).action;
    assert.deepEqual(edit({ kind: "delete", controls: [id("opt", 0), other] }).controls, [id("choice", 0), other]);
    assert.deepEqual(edit({ kind: "set", controls: [id("opt", 2)], property: "Caption", value: "a" }).controls, [id("choice", 2)]);
    assert.deepEqual(edit({ kind: "place", moves: [{ control: id("opt", 0), left: 1 }, { control: null, left: 2 }] }).moves, [{ control: id("choice", 0), left: 1 }, { control: null, left: 2 }]);
    assert.deepEqual(edit({ kind: "add", className: "Label", container: id("opt", 0) }).container, id("choice", 0));
    assert.equal(edit({ kind: "add", className: "Label", container: null }).container, null);
    assert.deepEqual(now({ text: "a", control: id("opt", 1), event: null }), { text: "a", control: id("choice", 1), event: null });
    assert.deepEqual(now({ control: null }), { control: null });
    assert.deepEqual(now({ controls: [id("opt", 0), other], scale: 1 }), { controls: [id("choice", 0), other], scale: 1 });
    assert.deepEqual(now({ pages: [{ control: id("opt"), page: 1 }] }), { pages: [{ control: id("choice"), page: 1 }] });
});
