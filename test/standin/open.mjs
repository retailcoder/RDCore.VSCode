// npm run try-designer: opens the form designer in a VS Code window of its own, on a form with the four panels, over the stand-in (platform.mjs) in place
// of a platform. Your own VS Code, its settings and its extensions aren't touched. Everything it makes is in out/try-designer.
//
// node test/standin/open.mjs [--no-slide] [--drop <ms>] [--edit <ms>] [--show <ms>] [--port <n>]
// With --no-slide, the controls that make room are there at once, in a window of its own, to compare the two.
// How long the platform takes to say where controls can go (80), to make an edit (60) and to draw the form (120). A long --drop, such as 1500, shows what
// happens when you let go before the answer. --port opens VS Code's debugging port, for a script that drives the window.
import * as esbuild from "esbuild";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../../", import.meta.url));
const slides = !process.argv.includes("--no-slide");
const here = path.join(root, "out", slides ? "try-designer" : "try-designer-no-slide");
const option = (name, otherwise) => {
    const at = process.argv.indexOf(`--${name}`);
    return at > 0 ? process.argv[at + 1] : otherwise;
};
const delays = { drop: Number(option("drop", 80)), edit: Number(option("edit", 60)), show: Number(option("show", 120)) };

const extension = path.join(here, "extension");
// the designer's editor hears and tells its page through the log (log.ts).
const logged = { name: "logged", setup: build => build.onResolve({ filter: /^vscode$/ }, ({ importer }) =>
    (path.basename(importer) === "designerEditor.ts" ? { path: path.join(root, "test/standin/log.ts") } : { path: "vscode", external: true })) };
await esbuild.build({
    plugins: [logged],
    absWorkingDir: root, entryPoints: ["test/standin/extension.ts"], outfile: path.join(extension, "dist/extension.js"), bundle: true, format: "cjs", platform: "node",
    external: ["vscode"], logLevel: "warning",
});
await esbuild.build({
    absWorkingDir: root, entryPoints: { designer: "src/page/main.ts" }, outdir: path.join(extension, "dist"), bundle: true, format: "iife", platform: "browser", target: "chrome138",
    logLevel: "warning",
});

const page = path.join(extension, "dist/designer.js");
fs.writeFileSync(page, fs.readFileSync(path.join(root, "test/standin/mouse.js"), "utf8") + fs.readFileSync(page, "utf8"));
if (!slides) {
    fs.appendFileSync(path.join(extension, "dist/designer.css"), "\n.piece { transition: none; }\n");
}

// the extension's own package, with only what the designer needs of it: no server, no setting, no other command.
const manifest = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const { customEditors, commands, menus } = manifest.contributes;
fs.writeFileSync(path.join(extension, "package.json"), JSON.stringify({
    name: "rdcore-designer-standin", displayName: "RDCore form designer over a stand-in", publisher: manifest.publisher, version: manifest.version, engines: manifest.engines,
    main: "./dist/extension.js", l10n: manifest.l10n, contributes: { customEditors, commands, menus },
}, null, 2));
for (const name of ["package.nls.json", "package.nls.fr.json"]) {
    fs.copyFileSync(path.join(root, name), path.join(extension, name));
}
fs.cpSync(path.join(root, "l10n"), path.join(extension, "l10n"), { recursive: true });

// a fresh form each time.
const project = path.join(here, "project");
fs.rmSync(project, { recursive: true, force: true });
fs.mkdirSync(path.join(project, ".vscode"), { recursive: true });
fs.copyFileSync(new URL("Panels.xaml", import.meta.url), path.join(project, "Panels.xaml"));
fs.writeFileSync(path.join(project, "Panels.rdform"), "Option Explicit\n");
fs.writeFileSync(path.join(project, ".vscode/settings.json"), JSON.stringify({ "workbench.editorAssociations": { "*.xaml": "rdcore.formDesigner" }, "workbench.startupEditor": "none" }, null, 2));

// a new user's VS Code, with nothing beside the form.
const user = path.join(here, "user", "User");
fs.mkdirSync(user, { recursive: true });
fs.writeFileSync(path.join(user, "settings.json"), JSON.stringify({
    "chat.disableAIFeatures": true, "workbench.secondarySideBar.defaultVisibility": "hidden", "git.enabled": false, "telemetry.telemetryLevel": "off",
}, null, 2));

const programs = process.platform === "win32"
    ? [path.join(process.env.LOCALAPPDATA ?? "", "Programs/Microsoft VS Code/Code.exe"), path.join(process.env.ProgramFiles ?? "", "Microsoft VS Code/Code.exe")]
    : process.platform === "darwin" ? ["/Applications/Visual Studio Code.app/Contents/MacOS/Electron"] : ["/usr/share/code/code", "/usr/bin/code"];
const program = process.env.VSCODE_PATH ?? programs.find(one => fs.existsSync(one));
if (!program) {
    console.error("VS Code isn't where it is usually installed. Set VSCODE_PATH to its program.");
    process.exit(1);
}
// what the mouse did and what the page and the stand-in told each other, without any name or text of the form. One file for each window, kept.
const log = path.join(here, "logs", `${new Date().toISOString().replace(/[:.]/g, "-")}.log`);
fs.mkdirSync(path.dirname(log), { recursive: true });
// started from a terminal of VS Code, the new window must not think it is that one's.
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(ELECTRON_|VSCODE_)/.test(name)));
const port = option("port");
spawn(program, [
    project, path.join(project, "Panels.xaml"), `--extensionDevelopmentPath=${extension}`, `--user-data-dir=${path.join(here, "user")}`, `--extensions-dir=${path.join(here, "extensions")}`,
    "--new-window", "--disable-workspace-trust", "--skip-welcome", "--skip-release-notes", "--disable-updates", ...(port ? [`--remote-debugging-port=${port}`] : []),
], { env: { ...env, RDCORE_STANDIN_DELAYS: JSON.stringify(delays), RDCORE_STANDIN_LOG: log }, detached: true, stdio: "ignore" }).unref();
console.log("VS Code opens on a form with the four panels. Drag its controls, or drag new ones from the toolbox.");
console.log(`What the mouse does there is logged, without the form's names and text, in ${log}`);
