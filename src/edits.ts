// The edits the language server asks its client to apply (workspace/applyEdit). No VS Code API here, so the tests run the very same code.
import type { ApplyWorkspaceEditParams } from "vscode-languageclient/node";

/**
 * The edit as VS Code is given it. One that creates a file is said to be a refactoring, and VS Code then saves the files it edits, unless the user
 * turned files.refactoring.autoSave off: the file it creates would be empty on disk until it is saved. Any other edit stays unsaved, one that renames
 * files included: undone once it is saved, the rename of a form leaves the form's text half renamed. What the server says itself of its edit is kept.
 */
export function savedWhenItCreatesAFile(params: ApplyWorkspaceEditParams): ApplyWorkspaceEditParams {
    const creates = params.edit.documentChanges?.some(change => "kind" in change && change.kind === "create");
    return creates ? { ...params, metadata: { isRefactoring: true, ...params.metadata } } : params;
}
