// A box that asks for a name and stays open while the name is refused, with the sentence under it.
import * as vscode from "vscode";

/**
 * Asks for a name, with one proposed. `accept` does what the name is for, and gives the sentence to show when it can't: the box then stays. It ends when
 * the box closes.
 */
export function askName(title: string, prompt: string, proposed: string, accept: (name: string) => Promise<string | null>): Promise<void> {
    const box = vscode.window.createInputBox();
    box.title = title;
    box.prompt = prompt;
    box.value = proposed;
    box.ignoreFocusOut = true;
    let closed = false;
    // a box closed while its name is being done ends once that is done.
    let doing: Promise<unknown> = Promise.resolve();
    return new Promise(resolve => {
        box.onDidChangeValue(() => (box.validationMessage = undefined));
        box.onDidAccept(async () => {
            if (box.busy) {
                return;
            }
            box.busy = true;
            box.enabled = false;
            const done = accept(box.value).catch((error: Error) => error.message);
            doing = done;
            const problem = await done;
            if (closed) {
                return;
            }
            box.busy = false;
            box.enabled = true;
            if (problem === null) {
                box.hide();
            } else {
                box.validationMessage = problem;
            }
        });
        box.onDidHide(() => {
            closed = true;
            box.dispose();
            void doing.then(() => resolve());
        });
        box.show();
    });
}
