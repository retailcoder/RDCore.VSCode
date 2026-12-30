// Every sentence the sources show through vscode.l10n has its French. package.json's own texts are settings.test.mjs's.
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { test } from "node:test";

const root = new URL("../", import.meta.url);
const read = name => fs.readFileSync(new URL(name, root), "utf8");

test("each text of the sources is in the French bundle", () => {
    const bundle = JSON.parse(read("l10n/bundle.l10n.fr.json"));
    const sources = fs.readdirSync(new URL("src/", root)).filter(name => name.endsWith(".ts"));
    const texts = sources.flatMap(name => [...read(`src/${name}`).matchAll(/l10n\.t\(\s*("(?:[^"\\]|\\.)*")/g)].map(match => JSON.parse(match[1])));
    assert.ok(texts.length > 0);
    assert.deepEqual(texts.filter(text => !(text in bundle)), []);
});
