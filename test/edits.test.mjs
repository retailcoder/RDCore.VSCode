// The code of the server's edits as the extension runs it (out/edits.js, built by esbuild.mjs): node --test test/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { savedWhenItCreatesAFile } = createRequire(import.meta.url)("../out/edits.js");

const text = { textDocument: { uri: "file:///c%3A/lab/Other.bas", version: 3 }, edits: [] };
const create = { kind: "create", uri: "file:///c%3A/lab/Board.xaml" };
const rename = { kind: "rename", oldUri: "file:///c%3A/lab/Board.frm", newUri: "file:///c%3A/lab/Board.rdform" };
const remove = { kind: "delete", uri: "file:///c%3A/lab/Board.frx" };

test("an edit that creates a file is given to VS Code as a refactoring, with every change in its order", () => {
    const params = { label: "Port", edit: { documentChanges: [text, rename, create, remove] } };

    assert.deepEqual(savedWhenItCreatesAFile(params), { ...params, metadata: { isRefactoring: true } });
});

test("an edit that creates no file is given as the server sent it", () => {
    for (const edit of [{ documentChanges: [text] }, { documentChanges: [text, rename, remove] }, { changes: { [text.textDocument.uri]: [] } }]) {
        const params = { edit };

        assert.equal(savedWhenItCreatesAFile(params), params);
    }
});

test("what the server says of its edit is kept", () => {
    const params = { edit: { documentChanges: [create] }, metadata: { isRefactoring: false } };

    assert.deepEqual(savedWhenItCreatesAFile(params).metadata, { isRefactoring: false });
});
