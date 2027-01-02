// The extension that open.mjs shows in a real VS Code: the designer alone, over the stand-in. Each answer takes as long as it is told to, so that the
// drag is felt as with a platform that works.
import { existsSync } from "node:fs";
import * as vscode from "vscode";
import { type DesignerPlatform, registerDesigner } from "../../src/designerEditor";
import { LayoutVersion } from "../../src/designer";
// @ts-expect-error: the tests are plain JavaScript.
import { answer } from "./platform.mjs";
import { write } from "./log";

const delays: Readonly<Record<string, number>> = JSON.parse(process.env.RDCORE_STANDIN_DELAYS ?? "{}");

export function activate(context: vscode.ExtensionContext): void {
    const output = vscode.window.createOutputChannel("RDCore stand-in");
    const changed = new vscode.EventEmitter<void>();
    const platform: DesignerPlatform = {
        version: () => LayoutVersion,
        request: async (method, params) => {
            const name = method.split("/").at(-1)!;
            write(`asked ${name}`);
            await new Promise(resolve => setTimeout(resolve, delays[name] ?? 20));
            try {
                // as over the pipe: the answer is made of a copy.
                const result = JSON.parse(JSON.stringify(answer(method, JSON.parse(JSON.stringify(params)), (uri: string) => existsSync(vscode.Uri.parse(uri).fsPath))));
                write(`answered ${name}${result.problem ? ", with a problem" : ""}${result.slots ? `, ${result.slots.length} slots` : ""}`);
                return result;
            } catch (error) {
                write(`failed ${name}`);
                throw error;
            }
        },
        applyEdit: async () => false,
        uriOf: uri => vscode.Uri.parse(uri),
        onDidChange: changed.event,
        log: message => output.appendLine(message),
    };
    context.subscriptions.push(output, changed);
    registerDesigner(context, platform);
}
