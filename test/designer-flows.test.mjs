// The designer's steps to the code (out/designerFlows.js, built by esbuild.mjs), with a platform and an editor that are only recorded: node --test test/
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const { folderOfForm, newForm, openHandler, renameControl } = createRequire(import.meta.url)("../out/designerFlows.js");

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
    const host = editor([changing, changing, changing]);
    assert.equal(await run(host), words.changing);
    assert.deepEqual(host.done.map(([what]) => what), ["request", "request"]);
});

const ofVersion = version => ({ ...found, edit: { changes: {} }, version });
const openModule = { versions: { [form.uri]: 1, [form.moduleUri]: 7 } };

test("a handler of another version of the module is asked for once more, then applied", async () => {
    const host = editor([ofVersion(6), ofVersion(7)], openModule);
    assert.equal(await run(host), null);
    assert.deepEqual(host.done.map(([what]) => what), ["request", "request", "apply", "show"]);
});

test("a handler still of another version the second time is said, and nothing is applied or shown", async () => {
    const host = editor([ofVersion(6), ofVersion(6), ofVersion(7)], openModule);
    assert.equal(await run(host), words.changing);
    assert.deepEqual(host.done.map(([what]) => what), ["request", "request"]);
});

test("a handler that says no version, or is of a module that isn't open here, is applied at once", async () => {
    for (const [version, open] of [[null, openModule], [undefined, openModule], [6, {}]]) {
        const host = editor([ofVersion(version)], open);
        assert.equal(await run(host), null, String(version));
        assert.deepEqual(host.done.map(([what]) => what), ["request", "apply", "show"], String(version));
    }
});

const rename = (host, applying = () => {}) => renameControl(host, form, control, "cmdSave", applying);
const renamed = { edit: { documentChanges: [] }, select: { name: "cmdSave", index: null }, problem: null };

test("a rename says the control's new name, then applies the platform's edit as a refactoring", async () => {
    const host = editor([renamed]);
    assert.equal(await rename(host, to => host.done.push(["applying", to])), null);
    assert.deepEqual(host.done, [
        ["request", "rdcore/designer/rename", { uri: form.uri, text: "<Form/>", control, newName: "cmdSave" }],
        ["applying", renamed.select],
        ["apply", renamed.edit, true],
    ]);
});

test("a refused rename gives the platform's sentence and changes nothing", async () => {
    const host = editor([{ edit: null, select: null, problem: "cmdSave is taken" }]);
    assert.deepEqual(await rename(host), "cmdSave is taken");
    assert.equal(host.done.length, 1);
});

test("a rename VS Code refuses says so", async () => {
    assert.deepEqual(await rename(editor([renamed], { applies: false })), words.codeNotChanged);
});

test("a rename made of a version a file has moved on from is applied by nobody, asked once, and said", async () => {
    const stale = { ...renamed, edit: { documentChanges: [{ textDocument: { uri: form.moduleUri, version: 3 }, edits: [] }] } };
    const typedMeanwhile = versions => (versions[form.uri]++, renamed);
    for (const answer of [stale, typedMeanwhile]) {
        const host = editor([answer, renamed], { versions: { [form.uri]: 1, [form.moduleUri]: 4 } });
        assert.deepEqual(await rename(host), words.changing);
        assert.deepEqual(host.done.map(([what]) => what), ["request"]);
    }
});

test("a rename's edit of a file that isn't open, or names no version, is applied", async () => {
    const edit = { documentChanges: [{ kind: "rename", oldUri: "file:///lab/A.xaml", newUri: "file:///lab/B.xaml" },
        { textDocument: { uri: "file:///lab/B.xaml", version: null }, edits: [] }, { textDocument: { uri: "file:///lab/Other.bas", version: 9 }, edits: [] }] };
    const host = editor([{ ...renamed, edit }]);
    assert.equal(await rename(host), null);
    assert.deepEqual(host.done.at(-1), ["apply", edit, true]);
});

const folder = "file:///lab/src/";
const files = [{ uri: `${folder}Order.rdform`, text: "header" }, { uri: `${folder}Order.xaml`, text: "<Form/>" }];
const proposal = { name: "Form1", files: [], open: null, problem: null };
const made = { name: "Order", files, open: files[1].uri, problem: null };

// a box that is given names one after another until one is taken, or is closed when there are none left.
function maker(answers, { names = ["Order"], there = [], creates = true } = {}) {
    const done = [];
    return {
        done,
        words: { exists: "exists", notCreated: "not created" },
        request: async (method, params) => (done.push(["request", method, params]), answers.shift()),
        askName: async (proposed, accept) => {
            done.push(["box", proposed]);
            for (const name of names) {
                const problem = await accept(name);
                if (problem === null) {
                    return;
                }
                done.push(["shown", problem]);
            }
        },
        say: problem => done.push(["say", problem]),
        exists: async uri => there.includes(uri),
        create: async asked => (done.push(["create", asked]), creates),
        openDesigner: async uri => done.push(["open", uri]),
    };
}

test("a new form is named in a box with the platform's proposal, made with one edit of both files, then opened", async () => {
    const host = maker([proposal, made]);
    await newForm(host, folder);
    assert.deepEqual(host.done, [
        ["request", "rdcore/designer/newForm", { folder, name: null }],
        ["box", "Form1"],
        ["request", "rdcore/designer/newForm", { folder, name: "Order" }],
        ["create", files],
        ["open", files[1].uri],
    ]);
});

test("a refused name keeps the box open with the sentence, and nothing is made until one is taken", async () => {
    const host = maker([proposal, { ...proposal, problem: "1x is no name" }, made], { names: ["1x", "Order"] });
    await newForm(host, folder);
    assert.deepEqual(host.done.map(([what]) => what), ["request", "box", "request", "shown", "request", "create", "open"]);
    assert.deepEqual(host.done[3], ["shown", "1x is no name"]);
});

test("neither file is made when one of them is there, and nothing opens when VS Code makes none", async () => {
    for (const [options, sentence, creations] of [[{ there: [files[1].uri] }, "exists", 0], [{ creates: false }, "not created", 1]]) {
        const host = maker([proposal, made], options);
        await newForm(host, folder);
        assert.deepEqual(host.done.filter(([what]) => what === "shown"), [["shown", sentence]]);
        assert.equal(host.done.filter(([what]) => what === "create").length, creations);
        assert.ok(!host.done.some(([what]) => what === "open"));
    }
});

test("the designer's + makes the new form in the open form's folder", async () => {
    const host = maker([proposal, made]);
    await newForm(host, folderOfForm(`${folder}Board.xaml`));
    assert.deepEqual(host.done[0], ["request", "rdcore/designer/newForm", { folder, name: null }]);

    const { contributes } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    const title = contributes.menus["editor/title"].filter(({ command }) => command.startsWith("rdcore.newForm"));
    assert.deepEqual(title.map(({ command }) => command), ["rdcore.newFormBeside"]);
    assert.equal(contributes.commands.find(({ command }) => command === "rdcore.newFormBeside").icon, "$(add)");
});

test("a folder that takes no form says why, with no box", async () => {
    const host = maker([{ ...proposal, problem: "no project" }]);
    await newForm(host, folder);
    assert.deepEqual(host.done.slice(1), [["say", "no project"]]);
});
