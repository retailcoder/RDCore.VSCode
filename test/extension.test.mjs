// What the extension tells the platform its folder is (src/extension.ts, bundled here), with a VS Code, a language client and processes that
// are only recorded: node --test test/
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { setImmediate as turn } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const require = createRequire(import.meta.url);
const repository = fileURLToPath(new URL("../", import.meta.url));
const { text: code } = esbuild.buildSync({
    absWorkingDir: repository, entryPoints: ["src/extension.ts"], bundle: true, write: false, format: "cjs", platform: "node",
    external: ["vscode", "vscode-languageclient/node"], logLevel: "error",
}).outputFiles[0];

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "rdcore-vscode-extension-"));
after(() => fs.rmSync(scratch, { recursive: true, force: true }));

// a module of which only the given members matter: anything else read of it can be read on, called and constructed.
function recorded(members = {}) {
    return new Proxy(function () {}, {
        get: (_, name) => (name in members ? members[name]
            : name === "then" ? undefined
            : name === Symbol.iterator ? [][Symbol.iterator].bind([])
            : name === Symbol.toPrimitive ? () => ""
            : (members[name] = recorded())),
        apply: () => recorded(),
        construct: () => recorded(),
    });
}

// activates the extension on a project folder below the opened folder, and gives the workspace folder of the language client, and the
// arguments the language server and the debug adapter are started with.
async function activated() {
    const platformRoot = path.join(scratch, "platform");
    const opened = path.join(scratch, "opened");
    const project = path.join(opened, "a project, été");
    for (const file of [path.join(project, ".rdproj"), path.join(platformRoot, "server.exe")]) {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, "");
    }
    fs.writeFileSync(path.join(platformRoot, "rdcore.json"), JSON.stringify({ langService: "server.exe" }));

    // VS Code's URI of a folder, spelled as nothing but VS Code would: what the platform is told can only have come from it.
    const Uri = { file: fsPath => ({ scheme: "file", fsPath, toString: () => `editor:${fsPath}` }) };
    const workspaceFolder = { uri: Uri.file(opened), name: "opened", index: 0 };
    let factory, clientOptions, serverArguments;
    // own properties only: the bundle copies a module's own properties as it imports it.
    const vscode = {
        Uri,
        EventEmitter: recorded(),
        ConfigurationTarget: recorded(),
        commands: recorded(),
        l10n: recorded(),
        lm: recorded(),
        window: recorded(),
        workspace: recorded({
            workspaceFolders: [workspaceFolder],
            textDocuments: [],
            getConfiguration: () => ({ get: key => (key === "platformRoot" ? platformRoot : undefined), inspect: () => undefined }),
        }),
        debug: recorded({ registerDebugAdapterDescriptorFactory: (_, registered) => void (factory = registered) }),
        DebugAdapterExecutable: class {
            constructor(command, args) {
                this.args = args;
            }
        },
    };
    const languageClient = {
        CancellationToken: recorded(),
        MessageType: recorded(),
        ShowMessageRequest: recorded(),
        State: recorded(),
        LanguageClient: class {
            constructor(id, name, serverOptions, options) {
                clientOptions = options;
                return recorded({ start: serverOptions });
            }
        },
    };
    const childProcess = {
        spawn: (executable, args) => {
            serverArguments = args;
            throw new Error("recorded, not started");
        },
    };

    const module = { exports: {} };
    const load = name => (name === "vscode" ? vscode : name === "vscode-languageclient/node" ? languageClient
        : name === "node:child_process" ? childProcess : require(name));
    new Function("require", "module", "exports", code)(load, module, module.exports);
    await module.exports.activate({ subscriptions: [], extension: { packageJSON: { contributes: { configuration: [] } } }, extensionUri: recorded() });
    // the server is started without the activation waiting for it.
    await turn();

    return {
        project,
        clientFolder: clientOptions.workspaceFolder.uri.toString(),
        serverArguments,
        adapterArguments: factory.createDebugAdapterDescriptor({ workspaceFolder, configuration: {} }).args,
    };
}

const workspaceOf = args => args[args.indexOf("--workspace") + 1];

test("the language server and the debug adapter are told the folder in the very spelling of the client's workspace folder", async () => {
    const { project, clientFolder, serverArguments, adapterArguments } = await activated();

    assert.equal(clientFolder, `editor:${project}`);
    assert.equal(workspaceOf(serverArguments), clientFolder);
    assert.equal(workspaceOf(adapterArguments), clientFolder);
});

test("vscode-languageclient sends the rootUri of the workspace folder it is given as that folder is spelled", () => {
    // the premise of the test above: the client's rootUri is VS Code's URI of the workspace folder's path.
    const client = fs.readFileSync(path.join(repository, "node_modules", "vscode-languageclient", "lib", "common", "client.js"), "utf8");
    assert.match(client, /rootUri: rootPath \? this\._c2p\.asUri\(vscode_1\.Uri\.file\(rootPath\)\) : null/);
});
