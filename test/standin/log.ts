// VS Code as the designer's editor sees it, with a log of what goes to its page and comes from it: kinds and numbers only, no name or text of a form.
import * as fs from "node:fs";
import * as vscode from "vscode";

export * from "vscode";

const file = process.env.RDCORE_STANDIN_LOG;

export function write(line: string): void {
    if (file) {
        fs.appendFileSync(file, `${new Date().toISOString().slice(11, 23)} ${line}\n`);
    }
}

interface Message {
    readonly type: string;
    readonly id?: number;
    readonly version?: number;
    readonly line?: string;
    readonly problem?: string | null;
    readonly action?: { readonly kind: string; readonly slot?: number | null };
}

function told(who: string, { type, id, version, problem, action }: Message): void {
    const parts = [type, id !== undefined && `#${id}`, version !== undefined && `version ${version}`, action && `${action.kind} slot ${action.slot ?? "none"}`, problem && "with a problem"];
    write(`${who}: ${parts.filter(Boolean).join(" ")}`);
}

const logging = (webview: vscode.Webview) => new Proxy(webview, {
    get(target, name) {
        const value = Reflect.get(target, name, target);
        if (name === "postMessage") {
            return (message: Message) => (told("to the page", message), target.postMessage(message));
        }
        if (name === "onDidReceiveMessage") {
            return (listener: (message: Message) => unknown) => target.onDidReceiveMessage((message: Message) => {
                if (message.type === "mouse") {
                    write(message.line!);
                } else {
                    told("from the page", message);
                    listener(message);
                }
            });
        }
        return typeof value === "function" ? value.bind(target) : value;
    },
    set: (target, name, value) => Reflect.set(target, name, value, target),
});

export const window = new Proxy(vscode.window, {
    get(target, name) {
        const value = Reflect.get(target, name, target);
        return name !== "registerCustomEditorProvider" ? value
            : (type: string, provider: vscode.CustomTextEditorProvider, options: object) => target.registerCustomEditorProvider(type, {
                resolveCustomTextEditor(document, panel, token) {
                    const webview = logging(panel.webview);
                    return provider.resolveCustomTextEditor(document, new Proxy(panel, {
                        get(panel, name) {
                            const value = name === "webview" ? webview : Reflect.get(panel, name, panel);
                            return typeof value === "function" ? value.bind(panel) : value;
                        },
                        set: (panel, name, value) => Reflect.set(panel, name, value, panel),
                    }), token);
                },
            }, options);
    },
});
