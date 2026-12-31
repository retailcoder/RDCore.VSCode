// How the language server's questions are shown (out/questions.js, built by esbuild.mjs): node --test test/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { Questions } = createRequire(import.meta.url)("../out/questions.js");

test("a question is a dialog while a request waits for it, and a notification before and after, whether the request works or fails", async () => {
    const questions = new Questions();
    const isDialog = () => questions.ask(async modal => modal);
    assert.equal(await isDialog(), false);
    assert.equal(await questions.during(isDialog), true);
    assert.equal(await isDialog(), false);
    await assert.rejects(questions.during(async () => Promise.reject(new Error("gone"))), /gone/);
    assert.equal(await isDialog(), false);
});

test("a question closed with no choice is answered with none", async () => {
    assert.equal(await new Questions().ask(async () => undefined), null);
});
