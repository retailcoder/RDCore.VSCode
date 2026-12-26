// The code of the server's edits as the extension runs it (out/edits.js, built by esbuild.mjs): node --test test/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { applyThenSave } = createRequire(import.meta.url)("../out/edits.js");

const uriOf = name => `file:///c%3A/lab/${name}`;
const text = name => ({ textDocument: { uri: uriOf(name), version: null }, edits: [] });
const create = { kind: "create", uri: uriOf("Board.xaml") };
const rename = { kind: "rename", oldUri: uriOf("Board.frm"), newUri: uriOf("Board.rdform") };
const remove = { kind: "delete", uri: uriOf("Board.frx") };
const port = { edit: { documentChanges: [rename, text("Board.rdform"), create, text("Board.xaml"), text("Other.bas"), remove] } };

// runs an edit, and what it put off: what happened, in its order. The callback given last runs after those put off before it.
async function run(params, { answer = { applied: true }, unsaved = [], on = true, save = () => Promise.resolve(true) } = {}) {
    const happened = [];
    const dirty = new Set(unsaved.map(uriOf));
    const files = {
        savesRefactorings: () => on,
        isUnsaved: uri => dirty.has(uri),
        save: uri => {
            happened.push(`save ${uri.split("/").at(-1)}`);
            return save(uri);
        },
        saveFailed: (uri, error) => happened.push(`failed ${uri.split("/").at(-1)}: ${error.message}`),
    };
    const next = async given => {
        assert.equal(given, params, "the edit is given as the server sent it");
        happened.push("applied");
        // the edit leaves each file whose text it writes unsaved.
        params.edit.documentChanges.forEach(change => change.textDocument && dirty.add(change.textDocument.uri));
        return answer;
    };
    const answered = await applyThenSave(params, next, files);
    assert.equal(answered, answer);
    happened.push("answered");
    await new Promise(resolve => setImmediate(resolve));
    return happened;
}

test("the server is answered first, then each file whose text the edit wrote is saved", async () => {
    // a save that never ends, as one that waits for the server would be.
    const happened = await run(port, { save: () => new Promise(() => {}) });

    assert.deepEqual(happened, ["applied", "answered", "save Board.rdform", "save Board.xaml", "save Other.bas"]);
});

test("a file with several edits is saved once", async () => {
    const happened = await run({ edit: { documentChanges: [create, text("Board.xaml"), text("Board.xaml")] } });

    assert.deepEqual(happened, ["applied", "answered", "save Board.xaml"]);
});

test("a file that was unsaved before the edit stays unsaved", async () => {
    const happened = await run(port, { unsaved: ["Other.bas"] });

    assert.deepEqual(happened, ["applied", "answered", "save Board.rdform", "save Board.xaml"]);
});

for (const [what, params, options] of [
    ["an edit that was not applied", port, { answer: { applied: false } }],
    ["an edit answered with an error", port, { answer: { code: -32603, message: "no" } }],
    ["an edit, with files.refactoring.autoSave off", port, { on: false }],
    ["an edit that creates no file", { edit: { documentChanges: [rename, text("Board.rdform"), remove] } }],
    ["an edit the server says is a refactoring, which VS Code saves", { ...port, metadata: { isRefactoring: true } }],
    ["an edit the server says is no refactoring", { ...port, metadata: { isRefactoring: false } }],
]) {
    test(`nothing is saved of ${what}`, async () => {
        assert.deepEqual(await run(params, options), ["applied", "answered"]);
    });
}

test("a save that fails is told, and the other files are saved", async () => {
    const happened = await run(port, { save: uri => (uri === uriOf("Board.rdform") ? Promise.reject(new Error("closed")) : Promise.resolve(true)) });

    assert.deepEqual(happened, ["applied", "answered", "save Board.rdform", "save Board.xaml", "save Other.bas", "failed Board.rdform: closed"]);
});
