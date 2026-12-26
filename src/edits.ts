// The edits the language server asks its client to apply (workspace/applyEdit). No VS Code API here, so the tests run the very same code.
import type { ApplyWorkspaceEditParams, ApplyWorkspaceEditResult, HandlerResult } from "vscode-languageclient/node";

/** What saving the files of an edit takes of the editor. A file is named by its URI as the edit has it. */
export interface EditedFiles {
    /** Whether the user has VS Code save the files of a refactoring (files.refactoring.autoSave). */
    savesRefactorings(): boolean;
    /** Whether a file is open with changes that are not saved. */
    isUnsaved(uri: string): boolean;
    /** Saves a file, and tells the user when it can't be written, as any save does. */
    save(uri: string): PromiseLike<unknown>;
    /** Told of a save that ended in an error of its own. */
    saveFailed(uri: string, error: unknown): void;
}

/**
 * Applies an edit as the server sent it, and answers the server. Only then, when the edit was applied and creates a file, are the files whose text it
 * edits saved: the file it creates would be empty on disk until then. The answer doesn't wait for them, because a save may ask the server to format the
 * file, and the server may answer nothing until the command that sent the edit ends. A file that had unsaved changes before the edit is left unsaved.
 * An edit that only renames files is not saved: undone once it is, the rename of a form leaves the form's text half renamed. Nor is one the server
 * says is a refactoring or not, which VS Code itself then saves or doesn't.
 */
export async function applyThenSave(
    params: ApplyWorkspaceEditParams,
    next: (params: ApplyWorkspaceEditParams) => HandlerResult<ApplyWorkspaceEditResult, void>,
    files: EditedFiles,
): Promise<Awaited<HandlerResult<ApplyWorkspaceEditResult, void>>> {
    const toSave = filesToSave(params).filter(uri => !files.isUnsaved(uri));
    const answer = await next(params);
    if ("applied" in answer && answer.applied && toSave.length > 0 && files.savesRefactorings()) {
        // the client sends the answer before anything that is put off until the next turn of the event loop.
        setImmediate(() => toSave.forEach(uri => void save(uri, files)));
    }

    return answer;
}

function filesToSave({ edit, metadata }: ApplyWorkspaceEditParams): string[] {
    const changes = edit.documentChanges ?? [];
    if (metadata?.isRefactoring !== undefined || !changes.some(change => "kind" in change && change.kind === "create")) {
        return [];
    }

    return [...new Set(changes.flatMap(change => ("textDocument" in change ? [change.textDocument.uri] : [])))];
}

async function save(uri: string, files: EditedFiles): Promise<void> {
    try {
        await files.save(uri);
    } catch (error) {
        files.saveFailed(uri, error);
    }
}
