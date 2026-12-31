// The keys of the designer's list of events (out/listbox.js, built by esbuild.mjs): node --test test/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { moveIn, typedIn } = createRequire(import.meta.url)("../out/listbox.js");

test("the arrows, Home, End and the page keys move in a list and stop at its ends", () => {
    const rows = [["ArrowDown", 0, 1], ["ArrowDown", 24, 24], ["ArrowUp", 1, 0], ["ArrowUp", 0, 0], ["Home", 7, 0], ["End", 7, 24], ["PageDown", 2, 12], ["PageDown", 20, 24], ["PageUp", 15, 5], ["PageUp", 4, 0]];
    for (const [key, at, to] of rows) {
        assert.equal(moveIn(key, at, 25), to, `${key} at ${at}`);
    }
    assert.equal(moveIn("Tab", 0, 25), undefined);
});

test("a letter goes to the next option that begins with it, and several letters to the first one from here", () => {
    const events = ["Click", "DblClick", "DragOver", "KeyDown", "KeyUp"];
    assert.equal(typedIn(events, 1, "d"), 2);
    assert.equal(typedIn(events, 2, "D"), 1);
    assert.equal(typedIn(events, 3, "keyu"), 4);
    assert.equal(typedIn(events, 3, "key"), 3);
    assert.equal(typedIn(events, 3, "z"), 3);
});
