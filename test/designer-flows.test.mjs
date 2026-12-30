// The designer's steps to the code (out/designerFlows.js, built by esbuild.mjs), with a platform and an editor that are only recorded: node --test test/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { openHandler, renameControl } = createRequire(import.meta.url)("../out/designerFlows.js");

const form = { uri: "file:///lab/Main.xaml", moduleUri: "file:///lab/Main.rdform", text: () => "<Form/>" };
const words = { changing: "changing", codeNotChanged: "code not changed" };
const control = { name: "cmdOK", index: null };
const at = { line: 4, character: 4 };
const found = { uri: form.moduleUri, position: at, edit: null, problem: null };

// an editor whose open documents have versions, a platform that answers in turn, and what was done in the order it was done.
function editor(answers, { versions = { [form.uri]: 1 }, applies = true } = {}) {
    const done = [];
    return {
        done, versions,
        words,
        request: async (method, params) => {
            done.push(["request", method, params]);
            const answer = answers.shift();
            return typeof answer === "function" ? answer(versions) : answer;
        },
        versionOf: uri => versions[uri],
        applyEdit: async (edit, refactoring) => {
            done.push(["apply", edit, refactoring]);
            return applies;
        },
    };
}
const run = (host, event = null) => openHandler(host, form, control, event, async (uri, position) => void host.done.push(["show", uri, position]));

test("a handler the module has is shown, with no edit", async () => {
    const host = editor([found]);
    assert.equal(await run(host, "Change"), null);
    assert.deepEqual(host.done, [
        ["request", "rdcore/designer/handler", { uri: form.uri, text: "<Form/>", control, event: "Change" }],
        ["show", form.moduleUri, at],
    ]);
});

test("a handler that is missing is written before the module is shown, and saved by nobody", async () => {
    const edit = { changes: {} };
    const host = editor([{ ...found, edit }]);
    assert.equal(await run(host), null);
    assert.deepEqual(host.done.slice(1), [["apply", edit, false], ["show", form.moduleUri, at]]);
});

test("a refusal gives its sentence, and nothing changes or opens", async () => {
    const host = editor([{ uri: null, position: null, edit: null, problem: "no" }]);
    assert.equal(await run(host), "no");
    assert.equal(host.done.length, 1);
});

test("an edit VS Code refuses is said, and the module isn't shown", async () => {
    const host = editor([{ ...found, edit: {} }], { applies: false });
    assert.equal(await run(host), words.codeNotChanged);
    assert.equal(host.done.at(-1)[0], "apply");
});

test("the platform is asked again when the form or its module changed while it answered", async () => {
    for (const changed of [form.uri, form.moduleUri]) {
        const late = versions => ((versions[changed] = 2), { ...found, edit: { stale: true } });
        const host = editor([late, found], { versions: { [form.uri]: 1, [form.moduleUri]: 1 } });
        assert.equal(await run(host), null, changed);
        assert.deepEqual(host.done.map(([what]) => what), ["request", "request", "show"], changed);
    }
});

test("an edit made from another version of an open file is asked again, and one of the open version is applied", async () => {
    const edit = version => ({ ...found, edit: { documentChanges: [{ textDocument: { uri: form.moduleUri, version }, edits: [] }] } });
    const host = editor([edit(6), edit(7)], { versions: { [form.uri]: 1, [form.moduleUri]: 7 } });
    assert.equal(await run(host), null);
    assert.deepEqual(host.done.map(([what]) => what), ["request", "request", "apply", "show"]);
});

test("files that keep changing end with a sentence, and nothing is applied", async () => {
    const changing = versions => (versions[form.uri]++, { ...found, edit: {} });
    const host = editor([changing, changing, changing, changing]);
    assert.equal(await run(host), words.changing);
    assert.deepEqual(host.done.map(([what]) => what), ["request", "request", "request"]);
});

const rename = (host, to = "cmdSave") => renameControl(host, form, control, to);
const renamed = { edit: { documentChanges: [] }, select: { name: "cmdSave", index: null }, problem: null };

test("a rename applies the platform's edit as a refactoring, and gives the control under its new name", async () => {
    const host = editor([renamed]);
    assert.deepEqual(await rename(host), { select: renamed.select, problem: null });
    assert.deepEqual(host.done, [
        ["request", "rdcore/designer/rename", { uri: form.uri, text: "<Form/>", control, newName: "cmdSave" }],
        ["apply", renamed.edit, true],
    ]);
});

test("a refused rename gives the platform's sentence and changes nothing", async () => {
    const host = editor([{ edit: null, select: null, problem: "cmdSave is taken" }]);
    assert.deepEqual(await rename(host), { select: null, problem: "cmdSave is taken" });
    assert.equal(host.done.length, 1);
});

test("a rename VS Code refuses says so and selects nothing", async () => {
    assert.deepEqual(await rename(editor([renamed], { applies: false })), { select: null, problem: words.codeNotChanged });
});

test("a rename made of a version a file has moved on from is applied by nobody, asked once, and said", async () => {
    const stale = { ...renamed, edit: { documentChanges: [{ textDocument: { uri: form.moduleUri, version: 3 }, edits: [] }] } };
    const typedMeanwhile = versions => (versions[form.uri]++, renamed);
    for (const answer of [stale, typedMeanwhile]) {
        const host = editor([answer, renamed], { versions: { [form.uri]: 1, [form.moduleUri]: 4 } });
        assert.deepEqual(await rename(host), { select: null, problem: words.changing });
        assert.deepEqual(host.done.map(([what]) => what), ["request"]);
    }
});

test("a rename's edit of a file that isn't open, or names no version, is applied", async () => {
    const edit = { documentChanges: [{ kind: "rename", oldUri: "file:///lab/A.xaml", newUri: "file:///lab/B.xaml" },
        { textDocument: { uri: "file:///lab/B.xaml", version: null }, edits: [] }, { textDocument: { uri: "file:///lab/Other.bas", version: 9 }, edits: [] }] };
    const host = editor([{ ...renamed, edit }]);
    assert.equal((await rename(host)).problem, null);
    assert.deepEqual(host.done.at(-1), ["apply", edit, true]);
});
