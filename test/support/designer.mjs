// The designer whole: its page (page.mjs) and its editor (src/designerEditor.ts), with a VS Code and a platform that are only recorded. The form's text is
// JSON, and each answer is made from the text and the names it was asked with, as the platform's: asked about a control the text doesn't have, it fails.
// A test holds the answers it wants to choose the moment of.
import * as esbuild from "esbuild";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { knownTo } from "../standin/platform.mjs";
import { loadPage } from "./page.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const { text: code } = esbuild.buildSync({
    absWorkingDir: root, entryPoints: ["src/designerEditor.ts"], bundle: true, write: false, format: "cjs", platform: "node", external: ["vscode", "vscode-languageclient/node"], logLevel: "error",
}).outputFiles[0];

class Signal {
    listeners = new Set();
    event = listener => (this.listeners.add(listener), { dispose: () => this.listeners.delete(listener) });
    fire(value) {
        [...this.listeners].forEach(listener => listener(value));
    }
}

class Uri {
    scheme = "file";
    authority = "";
    constructor(path) {
        this.path = path;
    }
    with({ path }) {
        return new Uri(path);
    }
    toString() {
        return `file://${this.path}`;
    }
    static parse = uri => new Uri(uri.replace("file://", ""));
    static joinPath = (uri, ...parts) => new Uri(parts.reduce((path, part) => (part === ".." ? path.replace(/\/[^/]*$/, "") : `${path.replace(/\/$/, "")}/${part}`), uri.path));
}

const keyOf = ({ name, index }) => (index === null ? name : `${name}(${index})`);

/** A button of a form's text. */
export const button = (name, top, more = {}) => ({ name, index: null, parent: null, left: 8, top, width: 80, height: 24, caption: name, ...more });

/**
 * An editor with the designer open on a form of some controls, shown and with nothing selected. Another platform may answer, about a text of its own: a
 * version, and what gives the answer to a request. The files that can be pictures are in memory: their content, by their path, "link" for a link, or
 * "unlisted" for one that no listing has, as a file under its short name.
 */
export async function openDesigner(controls, { version = 3, text, answer: answerOf, files = {} } = {}) {
    const disk = new Map(Object.entries(files));
    const onDisk = uri => {
        if (!disk.has(uri.path)) {
            throw new Error(`no file ${uri.path}`);
        }
        return Buffer.from(disk.get(uri.path));
    };
    const fileDialogs = [];
    const folders = [];
    const changed = new Signal();
    const renamedFiles = new Signal();
    const windowState = new Signal();
    const closed = new Signal();
    const commands = [];
    const tabsChanged = new Signal();
    const tabGroups = { all: [], activeTabGroup: { tabs: [] }, onDidChangeTabs: tabsChanged.event, onDidChangeTabGroups: () => nothing };
    const documents = new Map();
    const document = (path, text) => {
        const made = { uri: new Uri(path), version: 1, text, getText: () => made.text };
        documents.set(`file://${path}`, made);
        return made;
    };
    const undone = [];
    const setText = (target, text) => {
        undone.push([target, target.text]);
        target.text = text;
        target.version++;
        changed.fire({ document: target, contentChanges: [{}] });
    };
    const boxes = [];
    const panels = [];
    const nothing = { dispose() {} };
    const never = () => nothing;
    const kept = new Map();
    let provider;
    const registered = new Map();
    // what the editor showed in a text editor, the messages it said, and the files that aren't there.
    const shown = [];
    const messages = [];
    const missing = new Set();
    const vscode = {
        Uri,
        Disposable: { from: () => nothing },
        Position: class {}, Range: class {}, RelativePattern: class {},
        WorkspaceEdit: class {
            set(uri, edits) {
                Object.assign(this, { uri, edits });
            }
        },
        TextEdit: { replace: (_, newText) => newText },
        TabInputText: class {
            constructor(uri) {
                this.uri = uri;
            }
        },
        TabInputCustom: class {
            constructor(uri, viewType) {
                Object.assign(this, { uri, viewType });
            }
        },
        TextEditorSelectionChangeKind: {},
        FileType: { File: 1, SymbolicLink: 64 },
        l10n: { t: (text, ...values) => text.replace(/\{(\d)\}/g, (_, at) => values[at]) },
        env: { language: "en" },
        commands: { registerCommand: (name, run) => (registered.set(name, run), nothing), executeCommand: async (...command) => void commands.push(command) },
        window: {
            tabGroups, visibleTextEditors: [], onDidChangeTextEditorSelection: never,
            state: { focused: true }, onDidChangeWindowState: windowState.event,
            showTextDocument: async (uri, options) => void shown.push({ path: uri.path, ...options }),
            showInformationMessage: async message => void messages.push(message),
            registerCustomEditorProvider: (_, given) => ((provider = given), nothing),
            showOpenDialog: options => new Promise(choose => fileDialogs.push({ options, choose: path => choose(path && [new Uri(path)]) })),
            createInputBox() {
                const [accepted, hidden, valueChanged] = [new Signal(), new Signal(), new Signal()];
                const box = {
                    onDidAccept: accepted.event, onDidHide: hidden.event, onDidChangeValue: valueChanged.event, dispose() {},
                    show: () => boxes.push(box),
                    hide: () => hidden.fire(),
                    enter: name => ((box.value = name), accepted.fire()),
                };
                return box;
            },
        },
        workspace: {
            get textDocuments() {
                return [...documents.values()];
            },
            fs: {
                stat: async uri => {
                    if (missing.has(uri.path)) {
                        throw new Error("not found");
                    }
                    return {};
                },
                createDirectory: async uri => void folders.push(uri.path),
                readDirectory: async uri => [...disk].filter(([path, content]) => content !== "unlisted" && path.replace(/[^/]+$/, "") === uri.path.replace(/\/?$/, "/"))
                    .map(([path, content]) => [path.replace(/^.*\//, ""), content === "link" ? 65 : 1]),
                readFile: async uri => onDisk(uri),
                writeFile: async (uri, content) => void disk.set(uri.path, Buffer.from(content).toString()),
                copy: async (source, target, { overwrite }) => {
                    const content = onDisk(source).toString();
                    if (!overwrite && disk.has(target.path)) {
                        throw Object.assign(new Error(`${target.path} exists`), { code: "FileExists" });
                    }
                    disk.set(target.path, content);
                },
                delete: async uri => void (onDisk(uri), disk.delete(uri.path)),
            },
            openTextDocument: async uri => documents.get(uri.toString()),
            onDidChangeTextDocument: changed.event, onDidCreateFiles: never, onDidDeleteFiles: never, onDidRenameFiles: renamedFiles.event,
            createFileSystemWatcher: () => ({ onDidCreate: never, onDidChange: never, onDidDelete: never, ...nothing }),
            applyEdit: async ({ uri, edits }) => (setText(documents.get(uri.toString()), edits.at(-1)), true),
        },
    };

    // what the test holds, and what waits for it, in the order it came.
    const held = new Set();
    const waiting = [];
    const wait = what => (held.has(what) ? new Promise(resolve => waiting.push({ what, resolve })) : undefined);
    const unknown = [];
    const refusals = new Map();
    const handled = new Set();
    const answers = {
        show(form) {
            const at = control => (control ? { left: control.left, top: control.top } : { left: 0, top: 0 });
            const parentOf = control => form.controls.find(other => other.name === control.parent);
            const shared = { page: null, isShown: true, canMove: true, canResize: true, pages: [], selectedPage: null, standIn: null, tabIndex: null, isTabStop: false };
            const itself = { ...shared, control: null, className: "Form", parent: null, isContainer: true, bounds: { left: 0, top: 0, width: 400, height: 300 } };
            return {
                picture: { png: "", width: 400, height: 300, scale: 1 }, problem: null, errors: [],
                controls: [itself, ...form.controls.map(control => {
                    const parent = parentOf(control);
                    const { left, top, width, height } = control;
                    return {
                        ...shared, control: { name: control.name, index: control.index }, className: "CommandButton", isContainer: control.isContainer ?? false,
                        parent: parent ? { name: parent.name, index: parent.index } : null, bounds: { left: at(parent).left + left, top: at(parent).top + top, width, height },
                    };
                })],
            };
        },
        properties(form, { controls, designerVersion = 0 }) {
            const all = controls.length ? controls.map(control => find(form, control)) : [form];
            const property = (name, key) => ({
                name, category: "Misc", description: "", value: all.every(one => one[key] === all[0][key]) ? String(all[0][key]) : null, isDefault: true, editor: "text",
                choices: [], isReadOnly: false,
            });
            const properties = [property("Name", "name"), property("Caption", "caption"), property("Top", "top")];
            // a control of the form that has items answers them as a table, as the platform's: numbered by their place in the document.
            if (controls.length > 0 && all.every(one => one.items)) {
                const same = all.every(one => JSON.stringify(one.items) === JSON.stringify(all[0].items));
                const column = (name, value) => ({ name, category: "", description: "", value, isDefault: true, editor: "text", choices: [], isReadOnly: false });
                properties.push({
                    ...column("Items", same ? "" : null), editor: "items", display: same ? `${all[0].items.length} items` : null, isReadOnly: !same, isDefault: false,
                    items: same ? {
                        columns: [column("Text", ""), column("Value", null), column("Name", null), column("Tag", null)],
                        rows: all[0].items.map((values, from) => ({ from, level: 0, values: { Text: "", Value: null, Name: null, Tag: null, ...values } })),
                        maxLevel: 0, note: null,
                    } : null,
                });
            }
            return { properties: properties.map(property => knownTo(designerVersion, property)), problem: null };
        },
        events(form, { control }) {
            if (control) {
                find(form, control);
            }
            const event = (name, more) => ({ name, description: `${name}.`, isDefault: false, isHandled: handled.has(`${control?.name ?? "Form"}_${name}`), ...more });
            return { events: [event("MouseDown"), event("Click", { isDefault: true }), event("Enter")], problem: null };
        },
        handler: (form, { control }) => (find(form, control), { uri: null, position: null, edit: null, problem: null }),
        toolbox: () => ({ classes: [{ className: "CommandButton", label: "Button", group: "Common", width: 80, height: 24 }] }),
        edit(form, { action }) {
            let select = [];
            if (action.kind === "place") {
                for (const { control, left, top, width, height } of action.moves) {
                    // a move is in the form's places, and the text in the container's.
                    const moved = find(form, control);
                    const parent = form.controls.find(other => other.name === moved.parent) ?? { left: 0, top: 0 };
                    Object.assign(moved, { left: left - parent.left, top: top - parent.top, width, height });
                }
                select = action.moves.map(move => move.control);
            } else if (action.kind === "set" && action.items) {
                const names = action.items.map(item => item.values.Name?.toLowerCase()).filter(Boolean);
                if (new Set(names).size < names.length) {
                    return { edits: [], select: [], problem: "Two items have the same name." };
                }
                for (const one of action.controls.map(control => find(form, control))) {
                    one.items = action.items.map(({ from, values }) => ({ ...(from === null ? {} : one.items[from]), ...values }));
                }
                select = action.controls;
            } else if (action.kind === "set") {
                for (const one of action.controls.length ? action.controls.map(control => find(form, control)) : [form]) {
                    const name = action.property.toLowerCase();
                    one[name] = typeof one[name] === "number" ? Number(action.value) : action.value;
                }
                select = action.controls;
            } else if (action.kind === "delete") {
                form.controls = form.controls.filter(control => !action.controls.map(one => find(form, one)).includes(control));
            } else {
                let number = 1;
                while (form.controls.some(({ name }) => name === action.className + number)) {
                    number++;
                }
                form.controls.push(button(action.className + number, action.top, { left: action.left }));
                select = [{ name: action.className + number, index: null }];
            }
            return { edits: [{ range: { start: {}, end: {} }, newText: JSON.stringify(form) }], select, problem: null };
        },
        rename(form, { uri, control, newName }) {
            if (givesUp) {
                return { edit: null, select: null, problem: null };
            }
            if (form.controls.some(({ name }) => name === newName)) {
                return { edit: null, select: null, problem: `${newName} is taken.` };
            }
            const old = control ? find(form, control).name : form.name;
            for (const one of control ? form.controls : [form]) {
                one.name = one.name === old ? newName : one.name;
                one.parent = one.parent === old ? newName : one.parent;
            }
            const newUri = control ? uri : uri.replace(/[^/]+$/, `${newName}.xaml`);
            const files = control ? [] : [{ kind: "rename", oldUri: uri, newUri }];
            return { edit: { documentChanges: files, uri, newUri, text: JSON.stringify(form) }, select: control && { name: newName, index: control.index }, problem: null };
        },
    };
    function find(form, control) {
        const found = form.controls.find(one => one.name === control.name && one.index === control.index);
        if (!found) {
            unknown.push(keyOf(control));
            throw new Error(`no ${keyOf(control)}`);
        }
        return found;
    }

    const asked = [];
    let refused;
    let givesUp = false;
    const platform = {
        version: () => version, onDidChange: never, uriOf: Uri.parse, log() {},
        async request(method, params) {
            const name = method.split("/").at(-1);
            const sent = JSON.parse(JSON.stringify(params));
            asked.push({ method: name, ...sent });
            let answer;
            let error = refusals.get(name);
            try {
                answer = error ? undefined : answerOf ? answerOf(method, sent) : answers[name](sent.text && JSON.parse(sent.text), sent);
            } catch (thrown) {
                error = thrown;
            }
            await wait(name);
            if (error) {
                throw error;
            }
            return answer;
        },
        // the text changes first, and then VS Code saves the files, before it says the edit was applied.
        async applyEdit({ uri, newUri, text }) {
            if (refused) {
                refused();
                return false;
            }
            if (newUri === uri) {
                setText(documents.get(uri), text);
            } else {
                documents.delete(uri);
                document(Uri.parse(newUri).path, text);
            }
            await wait("save");
            return true;
        },
    };

    const main = document("/lab/Main.xaml", text ?? JSON.stringify({ name: "Main", caption: "Main", controls }));
    document("/lab/Main.rdform", "");
    const required = createRequire(import.meta.url);
    // the language client needs VS Code whole; the designer takes only the protocol's error codes of it.
    const modules = { vscode, "vscode-languageclient/node": required("vscode-languageserver-protocol") };
    const loaded = { exports: {} };
    // the editor's clock stands still: how long a test takes is no input of it.
    const now = Date.now();
    class StillDate extends Date {
        static now = () => now;
    }
    new Function("require", "module", "exports", "Date", code)(name => modules[name] ?? required(name), loaded, loaded.exports, StillDate);
    loaded.exports.registerDesigner({ extensionUri: new Uri("/ext"), subscriptions: [], globalState: { get: (key, value) => kept.get(key) ?? value, update: async (key, value) => void kept.set(key, value) } }, platform);

    // everything that isn't held comes to its end.
    const settle = async () => {
        for (let turn = 0; turn < 40; turn++) {
            await new Promise(resolve => setImmediate(resolve));
        }
    };

    /** A page and its editor, on the form's document. */
    function openPage(state, document = main) {
        const received = new Signal();
        const early = [];
        let page;
        const panel = {
            active: true, visible: true, onDidDispose: closed.event,
            webview: {
                asWebviewUri: uri => uri, onDidReceiveMessage: received.event,
                postMessage: async message => page.send(JSON.parse(JSON.stringify(message))),
            },
        };
        panels.push(panel);
        provider.resolveCustomTextEditor(document, panel);
        const load = (kept, focused) => {
            early.length = 0;
            let ready = false;
            const made = loadPage({ state: kept, focused, onPost: message => (ready ? received.fire(message) : early.push(message)) });
            ready = true;
            page = made;
            early.forEach(message => received.fire(message));
            return made;
        };
        return { page: load(state), load, latest: () => page };
    }

    const { page, load, latest } = openPage();
    await settle();
    const texts = [];
    const form = () => JSON.parse([...documents.values()].find(({ uri }) => uri.path.endsWith(".xaml")).text);
    return {
        page, boxes, asked, settle, form, shown, messages, disk, folders, fileDialogs,
        /** The user runs one of the extension's commands, by a key or the palette. */
        async run(command, ...args) {
            const done = registered.get(command)(...args);
            await settle();
            return { done };
        },
        /** A file is not in the folder. */
        remove: path => missing.add(path),
        /** The designers the editor asked VS Code to open or bring to the front, with where. */
        opened: () => commands.filter(([command]) => command === "vscode.openWith").map(([, uri, , options]) => ({ path: uri.path, ...options })),
        /** The form's text, and the user's own change of it beside the designer. */
        get text() {
            return main.text;
        },
        set text(value) {
            setText(main, value);
        },
        /** Ctrl+Z: VS Code undoes the last change of the text, unless the page keeps the key. */
        async undo() {
            if (!page.key("z", { ctrlKey: true }).stopped) {
                setText(...undone.pop());
                undone.pop();
            }
            await settle();
        },
        /** VS Code's window gets or loses the focus, or says something else of itself. */
        async focusWindow(focused) {
            windowState.fire({ focused });
            await settle();
        },
        /** VS Code hides the first designer's panel behind another tab. */
        hidePanel: () => (panels[0].visible = false),
        /** The names the platform was asked about and the text didn't have. */
        unknown,
        control: name => form().controls.find(control => control.name === name),
        hold: (...names) => names.forEach(name => held.add(name)),
        /** The answers held of a kind come, and those after them as usual. */
        async release(...names) {
            for (const name of names) {
                held.delete(name);
                for (const one of waiting.splice(0).filter(one => one.what === name || (waiting.push(one), false))) {
                    one.resolve();
                }
                await settle();
            }
        },
        /** The platform fails at a request, or VS Code refuses an edit of several files. */
        fail: method => refusals.set(method, new Error("gone")),
        /** The module has the handler of an event of a control, and the editor hears of the module's change. */
        async writeHandler(name) {
            handled.add(name);
            setText(documents.get("file:///lab/Main.rdform"), name);
            await settle();
        },
        /** VS Code closes the designer, which was in a column, has these tabs then (showTabs), and tells of files renamed, by their paths. */
        async closeAndRename(column, tabs, ...files) {
            closed.fire();
            this.showTabs(tabs, { closed: [{ input: new vscode.TabInputCustom(new Uri("/lab/Main.xaml"), "rdcore.formDesigner"), group: { viewColumn: column } }] });
            renamedFiles.fire({ files: files.map(([from, to]) => ({ oldUri: new Uri(from), newUri: new Uri(to) })) });
            await settle();
        },
        /** The editors in each column, with the user in one of them: a path, after a * for the one shown; a designer's path after "designer:". */
        showTabs(columns, event = { closed: [] }, active = 1) {
            tabGroups.all = columns.map((names, index) => {
                const tabs = names.map(name => {
                    const path = name.replace("*", "").replace("designer:", "");
                    const input = name.includes("designer:") ? new vscode.TabInputCustom(new Uri(path), "rdcore.formDesigner") : new vscode.TabInputText(new Uri(path));
                    return { input, isActive: name.startsWith("*") };
                });
                return { viewColumn: index + 1, isActive: index + 1 === active, tabs, activeTab: tabs.find(({ isActive }) => isActive) };
            });
            tabGroups.activeTabGroup = tabGroups.all[active - 1];
            tabsChanged.fire(event);
        },
        /** How often the designer took the active editor's place since the last time this was asked. */
        reopened: () => commands.splice(0).filter(([command, type]) => command === "reopenActiveEditorWith" && type === "rdcore.formDesigner").length,
        /** The user closes the platform's question about a rename with no answer. */
        giveUpRenames: () => (givesUp = true),
        refuseEdits: (typed = () => {}) => (refused = typed),
        /** The user types in the form's text, beside the designer. */
        type: change => setText(main, JSON.stringify(change(form()))),
        remember: () => texts.push(main.text),
        /** The text goes back, or forward, to one remembered. */
        async goTo(text) {
            setText(main, texts[text]);
            await settle();
        },
        /** VS Code restores a designer in a window loaded again, with the state its page kept. */
        restore(state) {
            const restored = openPage(state);
            return {
                async makeAgain() {
                    const made = restored.load(restored.page.state);
                    await settle();
                    return made;
                },
            };
        },
        openAnother: path => openPage(undefined, path && documents.get(`file://${path}`)).page,
        /** VS Code makes the page again after it hid it, with the state it kept, and with the keyboard unless the user is elsewhere. */
        async makeAgain({ focused = true } = {}) {
            // the state of the page that was there last, which may itself be one made again.
            const made = load(latest().state, focused);
            await settle();
            return made;
        },
    };
}
