// Choosing the file of a picture: where the file goes in the project (out/designerPictures.js), and the whole of it on the designer's page and its editor,
// over the stand-in and files in memory: node --test test/
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import { answer } from "./standin/platform.mjs";
import { open } from "./support/panels.mjs";

const { copyName, pathIn, placePicture } = createRequire(import.meta.url)("../out/designerPictures.js");

const at = (path, scheme = "file", authority = "") => ({ scheme, authority, path });

test("a file is in the project by the names of its path, with its letter case where the file system has regard to it", () => {
    for (const [folder, file, ignoresCase, path] of [
        ["/c:/App/", "/c:/App/assets/logo.png", false, "assets/logo.png"],
        ["/c:/App", "/c:/App/logo.png", false, "logo.png"],
        ["/C:/App/", "/c:/app/Logo.PNG", true, "Logo.PNG"],
        ["/home/App/", "/home/app/logo.png", false, undefined],
        ["/c:/App/", "/c:/App2/logo.png", true, undefined],
        ["/c:/App/", "/c:/logo.png", true, undefined],
        ["/Users/Cafe\u0301/", "/Users/Caf\u00e9/logo.png", true, "logo.png"],
    ]) {
        assert.equal(pathIn(at(folder), at(file), ignoresCase), path, `${folder} ${file}`);
    }
    assert.equal(pathIn(at("/App/"), at("/App/logo.png", "vscode-local"), true), undefined);
    assert.equal(pathIn(at("/App/", "file", "server"), at("/App/logo.png", "file", "other"), true), undefined);
});

test("a copy has the file's own name, made one that any system takes, and then a number", () => {
    for (const [path, first, second] of [
        ["/home/logo.png", "logo.png", "logo-2.png"],
        ["/home/my.logo.png", "my.logo.png", "my.logo-2.png"],
        ["/home/logo", "logo", "logo-2"],
        ["/home/at 10:32.png", "at 10-32.png", "at 10-32-2.png"],
        ["/home/..\\..\\logo.png", "logo.png", "logo-2.png"],
    ]) {
        assert.deepEqual([copyName(path, 1), copyName(path, 2)], [first, second]);
    }
});

/**
 * Files in memory, by path, of which no listing says anything, as of a file under its short name. A copy looks whether the name is free and writes later, as
 * VS Code's does; `fails` names the step that ends halfway.
 */
function diskOf(there, { fails } = {}) {
    const files = new Map(Object.entries(there));
    const put = (step, path, content) => {
        files.set(path, fails === step ? content.slice(0, 2) : content);
        if (fails === step) {
            throw new Error("the disk is full");
        }
    };
    const host = {
        ignoresCase: false, join: (folder, name) => at(folder.path + name), list: async () => [], read: async ({ path }) => Buffer.from(files.get(path)),
        write: async ({ path }, content) => put("write", path, content.toString()),
        copyNew: async (source, target) => {
            if (files.has(target.path)) {
                return false;
            }
            await null;
            put("copy", target.path, files.get(source.path));
            return true;
        },
        remove: async ({ path }) => void files.delete(path),
    };
    const place = chosen => placePicture(host, at("/App/"), at("/App/assets/"), at(chosen));
    return { place, files: () => Object.fromEntries(files) };
}

test("a name the file system has is taken, though no listing has it", async () => {
    const disk = diskOf({ "/home/logo.png": "logo", "/App/assets/logo.png": "theirs" });
    assert.equal((await disk.place("/home/logo.png")).path, "assets/logo-2.png");
    assert.deepEqual(disk.files(), { "/home/logo.png": "logo", "/App/assets/logo.png": "theirs", "/App/assets/logo-2.png": "logo" });
});

test("two pictures of one name at once are two files", async () => {
    const disk = diskOf({ "/a/logo.png": "A", "/b/logo.png": "B" });
    const placed = await Promise.all([disk.place("/a/logo.png"), disk.place("/b/logo.png")]);
    assert.deepEqual(placed.map(({ path }) => path), ["assets/logo.png", "assets/logo-2.png"]);
    assert.deepEqual(disk.files(), { "/a/logo.png": "A", "/b/logo.png": "B", "/App/assets/logo.png": "A", "/App/assets/logo-2.png": "B" });
});

test("a copy that fails deletes no file of the user's, and what was written to make it doesn't stay", async () => {
    for (const fails of ["write", "copy"]) {
        const disk = diskOf({ "/home/logo.png": "logo", "/App/assets/logo.png": "theirs" }, { fails });
        await assert.rejects(disk.place("/home/logo.png"), /the disk is full/);
        const { "/App/assets/logo-2.png": half, ...others } = disk.files();
        assert.deepEqual(others, { "/home/logo.png": "logo", "/App/assets/logo.png": "theirs" }, fails);
        // what a failed copy leaves under its name can't be told from a file that came meanwhile, and stays.
        assert.equal(half, fails === "copy" ? "lo" : undefined);
    }
});

/** The designer with cmdFree selected, in a project of some files beside one at /home/logo.png. */
async function withFiles(files = {}, { text = all => all, answerOf = answer } = {}) {
    let disk = new Map();
    const hasFile = uri => disk.has(decodeURIComponent(new URL(uri).pathname));
    const designer = await open((method, params) => answerOf(method, params, hasFile), 5, { files: { "/home/logo.png": "logo", ...files } });
    ({ disk } = designer);
    const { page, settle } = designer;
    designer.text = text(designer.text);
    await settle();
    page.click(page.box("cmdFree"));
    await settle();
    const row = () => page.row("Picture");
    return Object.assign(designer, {
        row,
        browse: () => (page.click(row().querySelector("button.more")), settle()),
        choose: path => (designer.fileDialogs.at(-1).choose(path), settle()),
        written: () => designer.text.match(/Name="cmdFree"[^>]*? Picture="([^"]*)"/)?.[1],
        /** What the files are now, without the one that is outside the project. */
        project: () => Object.fromEntries([...disk].filter(([path]) => path !== "/home/logo.png")),
    });
}

test("a file chosen from outside the project is copied there and is the picture, and one Undo takes the property back", async () => {
    const designer = await withFiles();
    await designer.browse();
    const [{ options }] = designer.fileDialogs;
    assert.deepEqual([options.defaultUri.path, options.canSelectMany, Object.values(options.filters)[0].includes("png")], ["/lab/", false, true]);
    await designer.choose("/home/logo.png");
    assert.deepEqual([designer.written(), designer.page.field("Picture").value, designer.folders], ["assets/logo.png", "assets/logo.png", ["/lab/assets/"]]);
    assert.deepEqual(designer.project(), { "/lab/assets/logo.png": "logo" });
    await designer.undo();
    assert.deepEqual([designer.written(), designer.page.field("Picture").value], [undefined, ""]);
});

test("a file of the project is the picture where it is", async () => {
    const designer = await withFiles({ "/lab/icons/save.png": "save" });
    await designer.browse();
    await designer.choose("/lab/icons/save.png");
    assert.deepEqual([designer.written(), designer.project()], ["icons/save.png", { "/lab/icons/save.png": "save" }]);
});

test("a copy never takes the place of a file, and the same file is not copied twice", async () => {
    for (const [there, written, files] of [
        // another picture of that name, in any letter case.
        [{ "/lab/assets/Logo.png": "other" }, "assets/logo-2.png", { "/lab/assets/Logo.png": "other", "/lab/assets/logo-2.png": "logo" }],
        // a link, also one that leads to the same picture.
        [{ "/home/logo.png": "link", "/lab/assets/logo.png": "link" }, "assets/logo-2.png", { "/lab/assets/logo.png": "link", "/lab/assets/logo-2.png": "link" }],
        [{ "/lab/assets/Logo.png": "logo" }, "assets/Logo.png", { "/lab/assets/Logo.png": "logo" }],
        // a name that the listing doesn't have and VS Code refuses.
        [{ "/lab/assets/logo.png": "unlisted" }, "assets/logo-2.png", { "/lab/assets/logo.png": "unlisted", "/lab/assets/logo-2.png": "logo" }],
        [{ "/lab/assets/logo.png": "other", "/lab/assets/logo-2.png": "logo" }, "assets/logo-2.png", { "/lab/assets/logo.png": "other", "/lab/assets/logo-2.png": "logo" }],
    ]) {
        const designer = await withFiles(there);
        await designer.browse();
        await designer.choose("/home/logo.png");
        assert.deepEqual([designer.written(), designer.project()], [written, files]);
    }
});

test("a picture that isn't taken leaves no copy, and the reason is said; a file that was there stays", async () => {
    const refusing = (method, params, hasFile) => (method.endsWith("/edit") ? { edits: [], select: [], problem: "Not that one." } : answer(method, params, hasFile));
    const failing = (method, params, hasFile) => {
        if (method.endsWith("/edit")) {
            throw new Error("gone");
        }
        return answer(method, params, hasFile);
    };
    for (const [answerOf, there, reason] of [
        [refusing, {}, /^Not that one\.$/],
        [failing, {}, /gone/],
        [refusing, { "/lab/assets/logo.png": "logo" }, /^Not that one\.$/],
    ]) {
        const designer = await withFiles(there, { answerOf });
        await designer.browse();
        await designer.choose("/home/logo.png");
        assert.match(designer.said() ?? "", reason);
        assert.deepEqual([designer.written(), designer.project()], [undefined, there]);
    }
});

test("a file that can't be read is said, and nothing changes", async () => {
    const designer = await withFiles();
    await designer.browse();
    await designer.choose("/home/gone.png");
    assert.match(designer.said() ?? "", /no file \/home\/gone\.png/);
    assert.deepEqual([designer.written(), designer.project()], [undefined, {}]);
});

test("one dialog is open at a time, and one given up changes nothing", async () => {
    const designer = await withFiles();
    await designer.browse();
    await designer.browse();
    assert.equal(designer.fileDialogs.length, 1);
    await designer.choose(undefined);
    assert.deepEqual([designer.said(), designer.requests("edit").length], [null, 0]);
    await designer.browse();
    assert.equal(designer.fileDialogs.length, 2);
});

test("the keyboard is on the picture again once the dialog is closed, unless the user has gone elsewhere", async () => {
    for (const path of ["/home/logo.png", undefined]) {
        const designer = await withFiles();
        const { page } = designer;
        await designer.browse();
        page.document.activeElement.blur();
        await designer.choose(path);
        assert.equal(page.document.activeElement, page.field("Picture"));
    }
    const designer = await withFiles();
    const { page } = designer;
    await designer.browse();
    page.field("Caption").focus();
    await designer.choose("/home/logo.png");
    assert.equal(page.document.activeElement, page.field("Caption"));
});

test("a path is typed, with no file to choose where the form is in no project", async () => {
    const noProject = (method, params, hasFile) => {
        const result = answer(method, params, hasFile);
        return method.endsWith("/properties") ? { ...result, properties: result.properties.map(property => ({ ...property, pictureFiles: null })) } : result;
    };
    const designer = await withFiles({ "/lab/save.png": "save" }, { answerOf: noProject });
    const { page } = designer;
    assert.equal(designer.row().querySelector("button.more"), null);
    page.fill("Picture", "save.png");
    await designer.key("Enter");
    assert.equal(designer.written(), "save.png");
    page.fill("Picture", "gone.png");
    await designer.key("Enter");
    assert.deepEqual([designer.written(), page.field("Picture").value, designer.said()], ["save.png", "save.png", "The project has no file gone.png."]);
});

test("a picture is removed by its button, and by Delete anywhere in the row but in a path", async () => {
    const remove = {
        "the button": ({ page, row }) => page.click(row().querySelector("button.reset")),
        "Delete on the button that browses": ({ page, row }) => (row().querySelector("button.more").focus(), page.key("Delete")),
        "Delete in the field of a picture the form holds": ({ page }) => (page.field("Picture").focus(), page.key("Delete")),
    };
    const withPicture = value => withFiles({}, { text: all => all.replace('Name="cmdFree"', `Name="cmdFree" Picture="${value}"`) });
    for (const [how, act] of Object.entries(remove)) {
        const isHeld = how.includes("holds");
        const designer = await withPicture(isHeld ? "iVBORw0K" : "logo.png");
        const field = designer.page.field("Picture");
        // what the form holds itself has no path.
        assert.deepEqual([field.value, field.getAttribute("placeholder")], isHeld ? ["", "(in the form)"] : ["logo.png", null], how);
        act(designer);
        await designer.settle();
        assert.deepEqual([designer.written(), designer.row().querySelector("button.reset")], [undefined, null], how);
    }

    const designer = await withPicture("logo.png");
    designer.page.field("Picture").focus();
    assert.equal(designer.page.key("Delete").defaultPrevented, false);
    await designer.settle();
    assert.equal(designer.written(), "logo.png");
});

test("a file copied under the path the property has already draws the form again, though no text changes", async () => {
    const unchanged = (method, params, hasFile) => (method.endsWith("/edit") ? { edits: [], select: [], problem: null } : answer(method, params, hasFile));
    const designer = await withFiles({}, { answerOf: unchanged });
    await designer.browse();
    const before = designer.asked.filter(({ method }) => method === "show").length;
    await designer.choose("/home/logo.png");
    assert.deepEqual([designer.asked.filter(({ method }) => method === "show").length - before, designer.project()], [1, { "/lab/assets/logo.png": "logo" }]);
});
