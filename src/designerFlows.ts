// What the designer does with the code: the steps between a choice of the user's and the files that change. The platform decides what changes; here it is
// only asked, about the text as it is, and its answer applied. No VS Code API, so the tests run the very same code.
import {
    type ControlId,
    type HandlerResult,
    type NewFile,
    type NewFormResult,
    type RenameResult,
    type TextPosition,
    HandlerMethod,
    NewFormMethod,
    RenameMethod,
    isStale,
} from "./designer";

/** The sentences of the editor's own, in VS Code's language. */
export interface FlowWords {
    /** The files kept changing while the platform was asked. */
    readonly changing: string;
    /** VS Code refused the edit of the code. */
    readonly codeNotChanged: string;
}

/** What the flows take of VS Code. A file is named by its URI as the platform has it. */
export interface FlowHost {
    readonly words: FlowWords;
    request<T>(method: string, params: unknown): Promise<T>;
    /** The version of an open document, or undefined when it isn't open. */
    versionOf(uri: string): number | undefined;
    /** Applies a WorkspaceEdit of the platform's; a refactoring is saved or not as VS Code is set to. */
    applyEdit(edit: object, refactoring: boolean): Promise<boolean>;
}

/** A form's two files: its document, whose text the requests carry, and its module, which the platform reads as the editor has it. */
export interface Form {
    readonly uri: string;
    readonly moduleUri: string;
    text(): string;
}

/**
 * Asks the platform about the form's text, and asks again when the document, the module or a file its edit changes was changed meanwhile: an edit is only
 * good for the text it was made from. So does an answer that says which version of the module it is of, when the module has another. Nothing when the files
 * kept changing.
 */
export async function askOfSameText<T extends { readonly edit?: object | null; readonly version?: number | null }>(
    host: FlowHost, form: Form, ask: (document: { uri: string; text: string }) => Promise<T>, attempts = 2,
): Promise<T | undefined> {
    const versions = () => [host.versionOf(form.uri), host.versionOf(form.moduleUri)].join();
    const isOfAnotherText = ({ edit, version }: T) => {
        const now = host.versionOf(form.moduleUri);
        return (edit && isStale(edit, uri => host.versionOf(uri))) || (typeof version === "number" && now !== undefined && version !== now);
    };
    for (let attempt = 0; attempt < attempts; attempt++) {
        const before = versions();
        const result = await ask({ uri: form.uri, text: form.text() });
        if (versions() === before && !isOfAnotherText(result)) {
            return result;
        }
    }
    return undefined;
}

/**
 * Goes to the procedure that handles a control's event, which the platform writes when the module has none; a null event is the class's default one, and
 * a null control the form. Gives the sentence to show when it couldn't.
 */
export async function openHandler(
    host: FlowHost, form: Form, control: ControlId | null, event: string | null, show: (uri: string, at: TextPosition) => Promise<void>,
): Promise<string | null> {
    const result = await askOfSameText(host, form, document => host.request<HandlerResult>(HandlerMethod, { ...document, control, event }));
    if (!result) {
        return host.words.changing;
    }
    if (result.problem !== null || !result.uri || !result.position) {
        return result.problem;
    }
    if (result.edit && !(await host.applyEdit(result.edit, false))) {
        return host.words.codeNotChanged;
    }

    await show(result.uri, result.position);
    return null;
}

/**
 * Renames a control, or the form for null, by the platform's own rename: its handlers and uses follow. `applying` hears the control's new name just
 * before the text has it. Gives the sentence to show when it couldn't.
 */
export async function renameControl(
    host: FlowHost, form: Form, control: ControlId | null, newName: string, applying: (to: ControlId | null) => void,
): Promise<string | null> {
    // asked once: when a file has moved on from the version the edit was made of, nothing is applied, and it is said.
    const result = await askOfSameText(host, form, document => host.request<RenameResult>(RenameMethod, { ...document, control, newName }), 1);
    if (!result) {
        return host.words.changing;
    }
    if (result.problem !== null || !result.edit) {
        return result.problem;
    }

    applying(result.select);
    return (await host.applyEdit(result.edit, true)) ? null : host.words.codeNotChanged;
}

/** What making a new form takes of VS Code. */
export interface NewFormHost {
    readonly words: {
        /** A file of the new form is there already. */
        readonly exists: string;
        /** VS Code didn't make the files. */
        readonly notCreated: string;
    };
    request<T>(method: string, params: unknown): Promise<T>;
    /** A box for the name, with one proposed, which stays open while `accept` gives a sentence. */
    askName(proposed: string, accept: (name: string) => Promise<string | null>): Promise<void>;
    say(problem: string): void;
    exists(uri: string): Promise<boolean>;
    /** Makes all the files with one edit, which one Undo takes back. */
    create(files: readonly NewFile[]): Promise<boolean>;
    openDesigner(uri: string): Promise<void>;
}

/** The folder of a form's document, where the designer's + makes a new one. */
export function folderOfForm(form: string): string {
    return new URL(".", form).href;
}

/** Makes a new form in a folder, under a name the user gives, and opens its designer. The platform names it and writes its files' text. */
export async function newForm(host: NewFormHost, folder: string): Promise<void> {
    const ask = (name: string | null) => host.request<NewFormResult>(NewFormMethod, { folder, name });
    const proposed = await ask(null);
    if (proposed.problem !== null) {
        host.say(proposed.problem);
        return;
    }

    let open: string | null = null;
    await host.askName(proposed.name, async name => {
        const made = await ask(name);
        if (made.problem !== null) {
            return made.problem;
        }
        // neither file is made when one is there: VS Code could make the other alone.
        for (const file of made.files) {
            if (await host.exists(file.uri)) {
                return host.words.exists;
            }
        }
        if (!(await host.create(made.files))) {
            return host.words.notCreated;
        }
        open = made.open;
        return null;
    });
    if (open !== null) {
        await host.openDesigner(open);
    }
}
