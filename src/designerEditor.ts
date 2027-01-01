// The form designer: a custom editor of a form's .xaml, whose text stays the only truth. The platform draws the form and answers what is on it; the page
// (src/page) shows it. Nothing here knows a rule of RDForms.
import { randomBytes } from "node:crypto";
import * as vscode from "vscode";
import { ErrorCodes, LSPErrorCodes, type WorkspaceEdit } from "vscode-languageclient/node";
import {
    type AboutControls,
    type ControlId,
    type DesignerItems,
    type DropResult,
    type EditAction,
    type EditResult,
    type EventsResult,
    type FormControl,
    type FromPage,
    type PageStrings,
    type Panels,
    type PanelTab,
    type PictureFiles,
    type PropertiesResult,
    type SelectedPage,
    type ShowResult,
    type TextPosition,
    type TextRange,
    type ToPage,
    type ToolboxResult,
    DefaultPanels,
    DropMethod,
    EditMethod,
    CodeVersion,
    EditingVersion,
    EventsMethod,
    LayoutVersion,
    NameProperty,
    OwnVersion,
    PreviewVersion,
    PropertiesMethod,
    ShowMethod,
    ToolboxMethod,
    controlAt,
    controlsOn,
    isPanelId,
    keepsPanels,
    keyOf,
    movedTo,
    namesPanel,
    otherHalf,
    withFold,
    withPage,
} from "./designer";
import { sameTable } from "./designerItems";
import { type FlowHost, type Form, type NewFormHost, folderOfForm, newForm, openHandler, renameControl } from "./designerFlows";
import { Names } from "./designerNames";
import { type PictureHost, placePicture } from "./designerPictures";
import { askName } from "./nameBox";

const ViewType = "rdcore.formDesigner";

// the key the folded groups of the designer's toolbox and properties are kept under, from one session to the next.
const FoldedKey = "rdcore.designer.folded";

// the key the widths of the designer's panels and the tab chosen are kept under, as the folded groups.
const PanelsKey = "rdcore.designer.panels";

// the context keys of the title bars' buttons (package.json): the files that are a form's, and whether the designer is on the active form.
const FormFilesContext = "rdcore.formFiles";

// the context key of the New Form command: a platform that makes forms is there.
const NewFormContext = "rdcore.canCreateForms";

/** The language server, as the designer uses it. */
export interface DesignerPlatform {
    /** The designer's version the server announces, 0 on an older platform; "starting" before it answers, and nothing when no server runs. */
    version(): number | "starting" | undefined;
    request<T>(method: string, params: unknown): Promise<T>;
    /** Applies an edit of the server's, of several files; a refactoring is saved or not as VS Code is set to. */
    applyEdit(edit: WorkspaceEdit, refactoring: boolean): Promise<boolean>;
    /** The URI the server gave, as VS Code has it. */
    uriOf(uri: string): vscode.Uri;
    readonly onDidChange: vscode.Event<void>;
    log(message: string): void;
}

// the platform, told the designer's version with each request. This is the only place that says it, so that no request can leave it out.
function saysVersion(platform: DesignerPlatform): DesignerPlatform {
    return { ...platform, request: (method, params) => platform.request(method, { ...(params as object), designerVersion: OwnVersion }) };
}

export function registerDesigner(context: vscode.ExtensionContext, server: DesignerPlatform): void {
    const platform = saysVersion(server);
    const forms = new FormFiles();
    const designers = new Set<Designer>();
    const renamed = new RenamedForms();
    const offerNewForm = () => void vscode.commands.executeCommand("setContext", NewFormContext, canCodeOn(platform));
    offerNewForm();
    context.subscriptions.push(
        platform.onDidChange(offerNewForm),
        vscode.commands.registerCommand("rdcore.newForm", (folder?: vscode.Uri) => makeForm(platform, folder)),
        // the + in a designer's title, which is given the open form's address: a command of its own, so that it is never taken for a folder.
        vscode.commands.registerCommand("rdcore.newFormBeside", (form: vscode.Uri) => makeForm(platform, vscode.Uri.parse(folderOfForm(form.toString())))),
        forms,
        renamed,
        vscode.window.registerCustomEditorProvider(ViewType, {
            resolveCustomTextEditor: (document, panel) => {
                const designer = new Designer(context.extensionUri, context.globalState, document, panel, platform, renamed.placeIn(document.uri));
                designers.add(designer);
                panel.onDidDispose(() => {
                    designers.delete(designer);
                    renamed.left(designer.uri, designer.place);
                });
            },
        }, { supportsMultipleEditorsPerDocument: true }),
        vscode.workspace.onDidRenameFiles(({ files }) => void renamed.reopen(files)),
        // the designer's context menu (package.json, webview/context).
        vscode.commands.registerCommand("rdcore.designer.renameControl", () => [...designers].find(designer => designer.active)?.askRename()),
        vscode.commands.registerCommand("rdcore.openFormDesigner", (uri?: vscode.Uri) => openDesigner(uri)),
        vscode.commands.registerCommand("rdcore.designer.viewCode", () => viewCode([...designers].find(designer => designer.active))),
        vscode.commands.registerCommand("rdcore.openFormText", async (uri?: vscode.Uri) => {
            const document = uri ?? activeFile();
            if (document) {
                await showText(document);
            }
        }),
    );
}

/** Whether the platform's designer reaches the code. */
function canCodeOn(platform: DesignerPlatform): boolean {
    const version = platform.version();
    return typeof version === "number" && version >= CodeVersion;
}

// the folder a new form goes in: the one given (the Explorer's), else the active file's in the workspace, else the one the user picks.
async function newFormFolder(given: vscode.Uri | undefined): Promise<vscode.Uri | undefined> {
    if (given instanceof vscode.Uri) {
        return given;
    }
    const file = activeFile();
    if (file && vscode.workspace.getWorkspaceFolder(file)) {
        return vscode.Uri.joinPath(file, "..");
    }
    const picked = await vscode.window.showOpenDialog({
        canSelectFiles: false, canSelectFolders: true, canSelectMany: false, defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
        title: vscode.l10n.t("New Form"), openLabel: vscode.l10n.t("Make the Form Here"),
    });
    return picked?.[0];
}

async function makeForm(platform: DesignerPlatform, given: vscode.Uri | undefined): Promise<void> {
    if (!canCodeOn(platform)) {
        return;
    }
    const folder = await newFormFolder(given);
    if (!folder) {
        return;
    }

    const prompt = vscode.l10n.t("Name of the new form, in {0}", vscode.workspace.asRelativePath(folder));
    const host: NewFormHost = {
        words: {
            exists: vscode.l10n.t("A file of that name is in the folder already."),
            notCreated: vscode.l10n.t("VS Code didn't make the form's files. Try again."),
        },
        request: (method, params) => platform.request(method, params),
        askName: (proposed, accept) => askName(vscode.l10n.t("New Form"), prompt, proposed, name => accept(name).catch(problemOf)),
        say: problem => void vscode.window.showErrorMessage(problem),
        exists: uri => exists(platform.uriOf(uri)),
        create: async files => {
            const edit = new vscode.WorkspaceEdit();
            for (const { uri, text } of files) {
                edit.createFile(platform.uriOf(uri), { overwrite: false, ignoreIfExists: false, contents: Buffer.from(text, "utf8") });
            }
            return vscode.workspace.applyEdit(edit);
        },
        openDesigner: async uri => void (await vscode.commands.executeCommand("vscode.openWith", platform.uriOf(uri), ViewType)),
    };
    try {
        // a folder's URI ends with a slash, so that a name resolved against it goes inside.
        await newForm(host, folder.toString().replace(/\/?$/, "/"));
    } catch (error) {
        platform.log(`The new form couldn't be made: ${(error as Error).message}`);
        void vscode.window.showErrorMessage(problemOf(error));
    }
}

function activeFile(): vscode.Uri | undefined {
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    return input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom ? input.uri : undefined;
}

async function exists(uri: vscode.Uri): Promise<boolean> {
    try {
        await vscode.workspace.fs.stat(uri);
        return true;
    } catch {
        return false;
    }
}

// a form is two files side by side, a .rdform module and a .xaml document: whichever is given, its document, or nothing when the other isn't there.
async function formDocument(uri: vscode.Uri): Promise<vscode.Uri | undefined> {
    const other = otherHalf(uri.path);
    if (!other) {
        return undefined;
    }
    const otherUri = uri.with({ path: other });
    return (await exists(otherUri)) ? (/\.xaml$/i.test(uri.path) ? uri : otherUri) : undefined;
}

// opens the designer of the file given (a title bar's button) or of the one in the active editor, and asks which form otherwise.
async function openDesigner(uri?: vscode.Uri): Promise<void> {
    const file = uri ?? activeFile();
    const document = (file && (await formDocument(file))) ?? (await pickForm());
    if (document) {
        // a designer that is open already, in any group, comes to the front: no second one.
        const viewColumn = columnShowing(input => input instanceof vscode.TabInputCustom && input.viewType === ViewType && input.uri.toString() === document.toString());
        await vscode.commands.executeCommand("vscode.openWith", document, ViewType, { viewColumn, preview: false });
    }
}

// the group that has a tab, the active one first; nothing when none has.
function columnShowing(has: (input: unknown) => boolean): vscode.ViewColumn | undefined {
    const { all, activeTabGroup } = vscode.window.tabGroups;
    return [activeTabGroup, ...all].find(group => group.tabs.some(tab => has(tab.input)))?.viewColumn;
}

// the code of the designer's form: its module, with the cursor where the user left it.
async function viewCode(designer: Designer | undefined): Promise<void> {
    if (!designer || !(await designer.commitTyped())) {
        return;
    }
    if (!(await formDocument(designer.uri))) {
        void vscode.window.showInformationMessage(noModule());
        return;
    }

    await showCode(designer.uri.with({ path: otherHalf(designer.uri.path)! }));
}

function noModule(): string {
    return vscode.l10n.t("This .xaml file has no .rdform file beside it, so it isn't an RDForms form.");
}

async function pickForm(): Promise<vscode.Uri | undefined> {
    const modules = await vscode.workspace.findFiles("**/*.rdform");
    const documents = (await Promise.all(modules.map(formDocument))).filter(document => document !== undefined);
    if (documents.length === 0) {
        void vscode.window.showInformationMessage(vscode.l10n.t("RDCore: the open folders have no RDForms form (a .rdform file with a .xaml file beside it)."));
        return undefined;
    }

    const items = documents.map(document => ({ label: vscode.workspace.asRelativePath(document), document }));
    items.sort((a, b) => a.label.localeCompare(b.label));
    return (await vscode.window.showQuickPick(items, { placeHolder: vscode.l10n.t("Choose the form to open in the designer") }))?.document;
}

// the form's text beside the designer, or in the other group where it is open already, with a position or a range of it selected.
async function showText(uri: vscode.Uri, range?: vscode.Range): Promise<void> {
    const designers = vscode.window.tabGroups.activeTabGroup;
    const open = vscode.window.tabGroups.all.find(group =>
        group !== designers && group.tabs.some(tab => tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uri.toString()));
    await vscode.window.showTextDocument(uri, { viewColumn: open?.viewColumn ?? vscode.ViewColumn.Beside, selection: range });
}

// the files of the open tabs that are a form's, for the title bars' button: a .xaml of another framework doesn't get it.
class FormFiles implements vscode.Disposable {
    private readonly known = new Set<string>();
    private readonly subscriptions = [
        vscode.window.tabGroups.onDidChangeTabs(() => void this.refresh()),
        vscode.workspace.onDidCreateFiles(() => void this.refresh()),
        vscode.workspace.onDidDeleteFiles(() => void this.refresh()),
        vscode.workspace.onDidRenameFiles(() => void this.refresh()),
    ];

    constructor() {
        void this.refresh();
    }

    dispose(): void {
        this.subscriptions.forEach(subscription => subscription.dispose());
    }

    private async refresh(): Promise<void> {
        const tabs = vscode.window.tabGroups.all.flatMap(group => group.tabs);
        const uris = tabs.map(tab => tab.input).filter(input => input instanceof vscode.TabInputText).map(input => input.uri);
        const forms = await Promise.all(uris.map(async uri => ((await formDocument(uri)) ? uri.toString() : undefined)));
        const found = new Set(forms.filter(uri => uri !== undefined));
        if (found.size !== this.known.size || [...found].some(uri => !this.known.has(uri))) {
            this.known.clear();
            found.forEach(uri => this.known.add(uri));
            await vscode.commands.executeCommand("setContext", FormFilesContext, [...found]);
        }
    }
}

// how long before VS Code tells of a rename it may have closed the designers of the files, in milliseconds.
const ClosedByRename = 2000;

/** Where the user was in a designer while its form was renamed: on a property, or null for the drawing; nothing when no rename was under way there. */
type Place = string | null | undefined;

// the designers VS Code closes because their file is renamed: it opens the file again in its default editor, which is the text for a .xaml, and only then
// tells of the rename. In the active editor, the designer takes that text's place, by the command VS Code has for its own "Reopen Editor With...": no
// other one replaces an editor whose file has changes, as after an Undo of the rename, without asking to save it. A tab behind another one, or in another
// group, waits until the user is there.
class RenamedForms implements vscode.Disposable {
    private closed: { readonly uri: string; readonly column: vscode.ViewColumn; readonly at: number }[] = [];
    // the tabs that have the text in a designer's place.
    private waiting: { readonly uri: string; readonly column: vscode.ViewColumn }[] = [];
    private readonly places = new Map<string, Place>();
    private readonly subscriptions = [
        vscode.window.tabGroups.onDidChangeTabs(({ closed }) => {
            for (const { input, group } of closed) {
                if (input instanceof vscode.TabInputCustom && input.viewType === ViewType) {
                    this.closed.push({ uri: input.uri.toString(), column: group.viewColumn, at: Date.now() });
                }
            }
            void this.replace();
        }),
        vscode.window.tabGroups.onDidChangeTabGroups(() => void this.replace()),
    ];

    dispose(): void {
        this.subscriptions.forEach(subscription => subscription.dispose());
    }

    /** A designer is gone, and the user was there in it. */
    left(uri: vscode.Uri, place: Place): void {
        if (place !== undefined) {
            this.places.set(uri.toString(), place);
        }
    }

    /** Where the user was in the designer that a new one on a document takes the place of. */
    placeIn(uri: vscode.Uri): Place {
        const place = this.places.get(uri.toString());
        this.places.delete(uri.toString());
        return place;
    }

    async reopen(files: readonly { readonly oldUri: vscode.Uri; readonly newUri: vscode.Uri }[]): Promise<void> {
        const now = Date.now();
        const recent = this.closed.filter(({ at }) => now - at < ClosedByRename);
        this.closed = [];
        const places = new Map(this.places);
        this.places.clear();
        for (const { uri, column } of recent) {
            const file = files.find(({ oldUri }) => uri === oldUri.toString() || uri.startsWith(`${oldUri.toString()}/`));
            if (!file) {
                continue;
            }
            const newUri = file.newUri.toString() + uri.slice(file.oldUri.toString().length);
            this.waiting.push({ uri: newUri, column });
            if (places.has(uri)) {
                this.places.set(newUri, places.get(uri));
            }
        }
        await this.replace();
    }

    private async replace(): Promise<void> {
        const { waiting } = this;
        this.waiting = [];
        for (const form of waiting) {
            const group = vscode.window.tabGroups.all.find(({ viewColumn }) => viewColumn === form.column);
            const tab = group?.tabs.find(({ input }) => input instanceof vscode.TabInputText && input.uri.toString() === form.uri);
            if (!group || !tab) {
                // the tab was closed.
                continue;
            }
            if (tab.isActive && group.isActive) {
                await vscode.commands.executeCommand("reopenActiveEditorWith", ViewType);
            } else {
                this.waiting.push(form);
            }
        }
    }
}

// the files as VS Code has them, on this machine or on the one its window is connected to. A Linux file system has regard to letter case.
const pictureHost: PictureHost<vscode.Uri> = {
    ignoresCase: process.platform !== "linux",
    join: (folder, name) => vscode.Uri.joinPath(folder, name),
    list: async folder => {
        await vscode.workspace.fs.createDirectory(folder);
        return (await vscode.workspace.fs.readDirectory(folder)).map(([name, type]) => ({ name, isFile: type === vscode.FileType.File }));
    },
    read: file => vscode.workspace.fs.readFile(file),
    write: (file, content) => vscode.workspace.fs.writeFile(file, content),
    copyNew: (source, target) => vscode.workspace.fs.copy(source, target, { overwrite: false }).then(() => true, error => {
        if ((error as { code?: unknown }).code === "FileExists") {
            return false;
        }
        throw error;
    }),
    remove: file => vscode.workspace.fs.delete(file, { useTrash: false }),
};

// how often a picture is asked for before the user is told that there is none.
const ShowAttempts = 3;

// the platform gave up on an answer, as it was asked about another text meanwhile.
function isOvertaken(error: unknown): boolean {
    return (error as { code?: unknown }).code === LSPErrorCodes.ContentModified;
}

/** Why what the user asked isn't done, in a sentence for them. */
class Refusal extends Error {}

function changing(): string {
    return vscode.l10n.t("The form's text was changing at the same time. Try again.");
}

// a platform registers only the requests it answers: one it doesn't know is a later platform's.
function problemOf(error: unknown): string {
    return (error as { code?: unknown }).code === ErrorCodes.MethodNotFound
        ? vscode.l10n.t("This version of the RDCore platform can't do that yet. Install a later one.")
        : vscode.l10n.t("The platform didn't answer: {0}", (error as Error).message);
}

function rangeOf(range: TextRange): vscode.Range {
    return new vscode.Range(positionOf(range.start), positionOf(range.end));
}

function positionOf(position: TextPosition): vscode.Position {
    return new vscode.Position(position.line, position.character);
}

function openDocument(uri: vscode.Uri): vscode.TextDocument | undefined {
    const target = uri.toString();
    return vscode.workspace.textDocuments.find(document => document.uri.toString() === target);
}

// a file in the group it is open in already, or else where the user is, with the cursor at a position, or where it is when none is given. It doesn't take
// the place of a preview tab, which may be the designer's: that would close it.
async function showCode(uri: vscode.Uri, at?: vscode.Position): Promise<void> {
    const viewColumn = columnShowing(input => input instanceof vscode.TabInputText && input.uri.toString() === uri.toString());
    await vscode.window.showTextDocument(uri, { viewColumn, preview: false, selection: at && new vscode.Range(at, at) });
}

// what the controls of each open document are called: two designers open on one form agree.
const namesOf = new WeakMap<vscode.TextDocument, Names>();

/** One designer open on a form's document. */
class Designer {
    private readonly subscriptions: vscode.Disposable[] = [];
    private moduleWatch: vscode.Disposable;
    private names: Names;
    // the versions of the document before the form was renamed: a version told to the page never goes back.
    private earlierVersions = 0;
    private pages: SelectedPage[] = [];
    private selection: readonly ControlId[] = [];
    // whether a page has said what is selected: until one has, what a window loaded again kept is the page's alone.
    private selectionTold = false;
    private controls: readonly FormControl[] = [];
    private controlsVersion = -1;
    // the version of the text since which the panels without a name have had their numbers, and whether a change under way leaves them theirs.
    private panelsFrom = 0;
    private keepingPanels = false;
    private scale = 1;
    // the tab this designer's page shows, which another designer may have made a different one of the remembered one.
    private tab: PanelTab = DefaultPanels.tab;
    private ready = false;
    private disposed = false;
    /** Where the user is, while the form is renamed from this designer. */
    place: Place;
    // what the user does is done in its order: each action is asked against the text the one before it left.
    private acting: Promise<void> = Promise.resolve();
    // who waits for the page to have entered what was typed, and how many of the user's changes the platform or VS Code refused.
    private readonly committing: (() => void)[] = [];
    private refusals = 0;
    // whether the user is choosing a file.
    private browsing = false;
    // the answer last told to the page, and whether the one on its way is told only when it differs: the user came back to the designer.
    private told: string | undefined;
    private isQuiet = false;
    private readonly showing = new Latest(() => inTurn(this.document.uri.toString(), () => this.show()), error => this.failed(error));
    private readonly describing = new Latest(() => this.describe(), error => this.failed(error));
    private readonly listing = new Latest(() => this.listEvents(), error => this.failed(error));

    constructor(
        private readonly extensionUri: vscode.Uri,
        private readonly state: vscode.Memento,
        private document: vscode.TextDocument,
        private readonly panel: vscode.WebviewPanel,
        private readonly platform: DesignerPlatform,
        private resumeAt: Place,
    ) {
        const { webview } = panel;
        this.names = namesOf.get(document) ?? new Names();
        namesOf.set(document, this.names);
        this.moduleWatch = this.watchModule();
        webview.options = { enableScripts: true, localResourceRoots: [vscode.Uri.joinPath(extensionUri, "dist")] };
        this.subscriptions.push(
            webview.onDidReceiveMessage((message: FromPage) => void this.receive(message)),
            vscode.workspace.onDidChangeTextDocument(event => {
                if (event.contentChanges.length === 0) {
                    return;
                }
                if (event.document === this.document) {
                    this.names.changed(this.document.getText());
                    this.forgetPanels();
                    this.changed();
                } else if (event.document.uri.toString() === this.form.moduleUri) {
                    this.listing.ask();
                }
            }),
            vscode.window.onDidChangeTextEditorSelection(event => this.textSelected(event)),
            this.windowFocus(),
            platform.onDidChange(() => {
                this.announce();
                this.refresh();
            }),
        );
        panel.onDidDispose(() => {
            this.disposed = true;
            this.entered();
            this.subscriptions.forEach(subscription => subscription.dispose());
            this.moduleWatch.dispose();
        });
        webview.html = this.html();
    }

    // the module may change on disk while it isn't open: by a check-out, or the platform's own tools.
    private watchModule(): vscode.Disposable {
        const module = vscode.Uri.parse(this.form.moduleUri);
        const watcher = vscode.workspace.createFileSystemWatcher(
            new vscode.RelativePattern(vscode.Uri.joinPath(module, ".."), module.path.slice(module.path.lastIndexOf("/") + 1)));
        const changed = () => this.listing.ask();
        return vscode.Disposable.from(watcher, watcher.onDidCreate(changed), watcher.onDidChange(changed), watcher.onDidDelete(changed));
    }

    // the page doesn't hear of the window's return when the keyboard is elsewhere in it.
    private windowFocus(): vscode.Disposable {
        let { focused } = vscode.window.state;
        return vscode.window.onDidChangeWindowState(state => {
            if (state.focused && !focused && this.panel.visible) {
                this.post({ type: "windowBack" });
            }
            focused = state.focused;
        });
    }

    // a file of the form, such as a picture, may have changed while the user was elsewhere: the same text is shown again. One that is being shown
    // already answers for this return too.
    private look(): void {
        if (this.panel.visible && !this.showing.isRunning) {
            this.isQuiet = true;
            this.showing.ask();
        }
    }

    // a panel's number is good for one text: what was selected by its number isn't any more.
    private forgetPanels(): void {
        if (!this.keepingPanels) {
            this.panelsFrom = this.version;
            this.selection = this.selection.filter(control => !isPanelId(control));
        }
    }

    // the page hears of every version of the text at once: what it shows is out of date from then on.
    private changed(): void {
        this.post({ type: "changed", version: this.version });
        this.refresh();
    }

    get uri(): vscode.Uri {
        return this.document.uri;
    }

    get active(): boolean {
        return this.panel.active;
    }

    askRename(): void {
        this.post({ type: "askRename" });
    }

    /**
     * Enters what is typed in a field of the page and not entered yet, and waits for the user's changes to be made: the user is about to leave the
     * designer. False when one was refused, which the page says.
     */
    async commitTyped(): Promise<boolean> {
        const refusals = this.refusals;
        if (this.ready && !this.disposed) {
            await new Promise<void>(resolve => {
                this.committing.push(resolve);
                this.post({ type: "commit" });
            });
        }
        await this.acting;
        return this.refusals === refusals;
    }

    private entered(): void {
        this.committing.splice(0).forEach(resolve => resolve());
    }

    private post(message: ToPage): void {
        if (!this.disposed) {
            void this.panel.webview.postMessage(message);
        }
    }

    private async receive(message: FromPage): Promise<void> {
        switch (message.type) {
            case "ready": {
                // VS Code makes the page again after it hid it: the selection is this designer's to give back, not the old page's, which may not have drawn
                // the last change.
                const again = this.ready;
                this.ready = true;
                this.scale = message.scale;
                this.announce();
                this.refresh();
                if (this.resumeAt !== undefined) {
                    this.post({ type: "resume", property: this.resumeAt });
                    this.resumeAt = undefined;
                } else if (again) {
                    this.post({ type: "resume", property: null, controls: this.selectionTold ? this.selection : undefined });
                }
                break;
            }
            case "scale":
                this.scale = message.scale;
                this.showing.ask();
                break;
            case "select":
                this.selection = message.controls;
                this.selectionTold = true;
                this.describing.ask();
                this.listing.ask();
                if (message.reveal) {
                    this.revealInText(message.controls.at(-1));
                }
                break;
            case "page":
                this.pages = withPage(this.pages, message.control, message.page);
                this.showing.ask();
                break;
            case "committed":
                this.entered();
                break;
            case "edit":
                this.act(() => this.edit(message.id, message.action, message.version, message.was));
                break;
            case "drop":
                await this.findSlots(message);
                break;
            case "picture":
                this.showing.askOnce();
                break;
            case "look":
                this.look();
                break;
            case "rename":
                this.act(() => this.renameInList(message.id, message.control, message.newName));
                break;
            case "browse":
                await this.browse(message.controls, message.property, message.version);
                break;
            case "fold":
                await this.state.update(FoldedKey, withFold(this.folded, message.group, message.folded));
                break;
            case "panels":
                if (message.panels.tab) {
                    this.tab = message.panels.tab;
                    this.listing.ask();
                }
                await this.state.update(PanelsKey, { ...this.panels, ...message.panels });
                break;
            case "place":
                this.place = message.property;
                break;
            case "askName":
                await this.renameInBox(message.control);
                break;
            case "handler":
                this.act(() => this.openHandler(message.control, message.event));
                break;
            case "openText":
                await showText(this.document.uri, message.at ? new vscode.Range(positionOf(message.at), positionOf(message.at)) : undefined);
                break;
        }
    }

    // draws the form again, and reads the selection's properties again: the text changed, or the platform came or went.
    private refresh(): void {
        if (this.ready) {
            this.showing.ask();
            this.describing.ask();
            this.listing.ask();
        }
    }

    private act(action: () => Promise<void>): void {
        this.acting = this.acting.then(action).catch(error => this.failed(error));
    }

    // as act, for a caller that waits for the answer.
    private inTurnOfActions<T>(action: () => Promise<T>): Promise<T> {
        const done = this.acting.then(action);
        this.acting = done.then(() => {}, () => {});
        return done;
    }

    private get canEdit(): boolean {
        const version = this.platform.version();
        return typeof version === "number" && version >= EditingVersion;
    }

    private get canCode(): boolean {
        return canCodeOn(this.platform);
    }

    private get canLayOut(): boolean {
        const version = this.platform.version();
        return typeof version === "number" && version >= LayoutVersion;
    }

    private get form(): Form {
        const module = this.document.uri.with({ path: otherHalf(this.document.uri.path) ?? this.document.uri.path });
        return { uri: this.document.uri.toString(), moduleUri: module.toString(), text: () => this.document.getText() };
    }

    private get folded(): readonly string[] {
        return this.state.get<string[]>(FoldedKey, []);
    }

    private get panels(): Panels {
        return { ...DefaultPanels, ...this.state.get<Partial<Panels>>(PanelsKey, {}) };
    }

    private get version(): number {
        return this.earlierVersions + this.document.version;
    }

    // every request about the form goes out here, about its controls as the text calls them at that moment.
    private request<T>(method: string, params: AboutControls): Promise<T> {
        return this.platform.request<T>(method, this.names.asked(params));
    }

    private requestOfText<T>(method: string, params: AboutControls & { readonly scale?: number }): Promise<T> {
        return this.request<T>(method, { uri: this.document.uri.toString(), text: this.document.getText(), ...params } as AboutControls);
    }

    private get flows(): FlowHost {
        return {
            words: {
                changing: vscode.l10n.t("The form's files were changing at the same time. Try again."),
                codeNotChanged: vscode.l10n.t("VS Code didn't change the form's code. Try again."),
            },
            request: (method, params) => this.request(method, params as AboutControls),
            versionOf: uri => openDocument(this.platform.uriOf(uri))?.version,
            applyEdit: async (edit, refactoring) => {
                let applied = false;
                try {
                    applied = await this.platform.applyEdit(edit as WorkspaceEdit, refactoring);
                } finally {
                    if (this.names.settle(applied)) {
                        this.refresh();
                    }
                }
                if (applied) {
                    await this.follow(edit);
                }
                return applied;
            },
        };
    }

    // renaming the form renames its files: what the user asked meanwhile is of the document under its new name. VS Code may open another designer on it.
    private async follow(edit: object): Promise<void> {
        const uri = movedTo(edit, uri => this.platform.uriOf(uri).toString() === this.document.uri.toString());
        if (uri === undefined) {
            return;
        }

        const moved = await vscode.workspace.openTextDocument(this.platform.uriOf(uri));
        this.earlierVersions += this.document.version;
        this.document = moved;
        namesOf.set(moved, this.names);
        if (!this.disposed) {
            this.moduleWatch.dispose();
            this.moduleWatch = this.watchModule();
            this.changed();
        }
    }

    // tells the page what the platform does, and what its toolbox has.
    private announce(): void {
        const { canEdit, canCode, canLayOut } = this;
        if (!this.ready) {
            return;
        }

        this.tab = this.panels.tab;
        this.post({ type: "panels", panels: this.panels });
        this.post({ type: "platform", canEdit, canCode, canLayOut });
        this.post({ type: "folded", groups: this.folded });
        if (canEdit) {
            this.act(async () => {
                const { classes } = await this.platform.request<ToolboxResult>(ToolboxMethod, {});
                this.post({ type: "toolbox", classes });
            });
        }
    }

    // the page is always answered: it shows no new picture until it is.
    private async edit(id: number, action: EditAction, version: number, was?: DesignerItems): Promise<void> {
        let select: readonly ControlId[] = [];
        let problem: string | null;
        try {
            ({ select, problem } = was && action.kind === "set" ? await this.changeItems(action, was) : await this.change(action, version));
        } catch (error) {
            this.platform.log(`The form designer's edit failed: ${(error as Error).message}`);
            problem = problemOf(error);
        }

        this.post({ type: "edited", id, version: this.version, select: select.map(control => this.names.keyFor(control)), problem });
        if (problem) {
            this.refusals++;
            // the list of properties goes back to what the text says.
            this.describing.ask();
        }
    }

    // where the page's controls can go in a container. The page is always answered, and a text that changes meanwhile ends its drag.
    private async findSlots({ id, container, page, controls, className }: FromPage & { readonly type: "drop" }): Promise<void> {
        let result: DropResult;
        try {
            result = this.names.slots(await this.requestOfText<DropResult>(DropMethod, {
                container, page, controls, className, scale: this.scale, pages: this.pages,
            } as AboutControls));
        } catch (error) {
            this.platform.log(`The form designer couldn't ask where controls go: ${(error as Error).message}`);
            result = { slots: [], problem: isOvertaken(error) ? changing() : problemOf(error) };
        }
        this.post({ type: "slots", id, result });
    }

    // whether an action has places of another text, or names a panel by the number it had there: a value, a control to delete, or a step to the next
    // place in a panel, has neither.
    private isStale(action: EditAction, read: number): boolean {
        return (read !== this.version && !["set", "delete", "step"].includes(action.kind)) || (read < this.panelsFrom && namesPanel({ action }));
    }

    private async change(action: EditAction, read: number): Promise<{ select: readonly ControlId[]; problem: string | null }> {
        // an answer to a text that changed meanwhile, by typing beside the designer, is asked again, unless the action went by that text.
        for (let attempt = 0; attempt < 3 && !this.isStale(action, read); attempt++) {
            const { version } = this.document;
            const result = await this.requestOfText<EditResult>(EditMethod, { action });
            if (this.document.version !== version) {
                continue;
            }
            return this.apply(action, result);
        }
        return { select: [], problem: changing() };
    }

    // the items a dialog sets are numbered as it read them: they go only to a text that still has those items, and are never sent again by themselves.
    private async changeItems(action: EditAction & { readonly kind: "set" }, was: DesignerItems): Promise<{ select: readonly ControlId[]; problem: string | null }> {
        const { version } = this.document;
        const { properties, problem } = await this.requestOfText<PropertiesResult>(PropertiesMethod, { controls: action.controls });
        if (problem !== null) {
            return { select: [], problem };
        }
        const now = properties.find(property => property.name === action.property)?.items;
        if (!now || !sameTable(was, now)) {
            return {
                select: [],
                problem: vscode.l10n.t("The items changed in the form's text while this dialog was open. Copy your rows, close the dialog and open it again."),
            };
        }
        if (this.document.version !== version) {
            return { select: [], problem: changing() };
        }
        const result = await this.requestOfText<EditResult>(EditMethod, { action });
        return this.document.version === version ? this.apply(action, result) : { select: [], problem: changing() };
    }

    // one answer is one edit of the text, and one Undo.
    private async apply(action: EditAction, result: EditResult): Promise<{ select: readonly ControlId[]; problem: string | null }> {
        if (result.problem !== null || result.edits.length === 0) {
            return result;
        }

        const edit = new vscode.WorkspaceEdit();
        edit.set(this.document.uri, result.edits.map(({ range, newText }) => vscode.TextEdit.replace(rangeOf(range), newText)));
        this.keepingPanels = keepsPanels(action);
        try {
            return (await vscode.workspace.applyEdit(edit)) ? result : { select: [], problem: vscode.l10n.t("VS Code didn't change the form's text. Try again.") };
        } finally {
            this.keepingPanels = false;
        }
    }

    // the user chooses the file of a picture. What they do in the designer while the dialog is open is done without waiting for it.
    private async browse(controls: readonly ControlId[], property: string, read: number): Promise<void> {
        if (this.browsing) {
            return;
        }
        this.browsing = true;
        try {
            const files = await this.inTurnOfActions(() => this.pictureFilesOf(controls, property));
            const chosen = await vscode.window.showOpenDialog({
                title: vscode.l10n.t("Choose a file for {0}", property), defaultUri: this.platform.uriOf(files.projectFolder),
                canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { [vscode.l10n.t("Pictures")]: [...files.extensions] },
            });
            // VS Code's own dialog takes the keyboard out of the page's fields: the user goes on from the property.
            this.post({ type: "resume", property });
            // the designer may be closed while the dialog is open.
            if (chosen?.[0] && !this.disposed) {
                this.act(() => this.setPicture(controls, property, chosen[0], read));
            }
        } catch (error) {
            this.refusePicture(error);
        } finally {
            this.browsing = false;
        }
    }

    // sets a picture to the file chosen, whose copy in the project goes when the form doesn't take it.
    private async setPicture(controls: readonly ControlId[], property: string, chosen: vscode.Uri, read: number): Promise<void> {
        const action = { kind: "set", controls, property, value: "" } as const;
        let copy: vscode.Uri | undefined;
        try {
            if (this.isStale(action, read)) {
                throw new Refusal(changing());
            }
            // the form may be in another folder since the dialog was opened.
            const { projectFolder, copyFolder } = await this.pictureFilesOf(controls, property);
            const placed = await placePicture(pictureHost, this.platform.uriOf(projectFolder), this.platform.uriOf(copyFolder), chosen).catch(error => {
                this.platform.log(`The picture couldn't be copied: ${(error as Error).message}`);
                throw new Refusal(vscode.l10n.t("The picture couldn't be copied to the project: {0}", (error as Error).message));
            });
            copy = placed.copy;
            const before = this.version;
            const { problem } = await this.change({ ...action, value: placed.path }, read);
            if (problem !== null) {
                throw new Refusal(problem);
            }
            // a file copied under the path the form has already changes no text, so nothing else has it drawn.
            if (copy && this.version === before && this.panel.visible) {
                this.showing.ask();
            }
        } catch (error) {
            this.refusePicture(error);
            if (copy) {
                await Promise.resolve(pictureHost.remove(copy)).catch(error => this.platform.log(`The copy of a picture couldn't be deleted: ${(error as Error).message}`));
            }
        }
    }

    // where the picture files of a property are, as the platform has it now.
    private async pictureFilesOf(controls: readonly ControlId[], property: string): Promise<PictureFiles> {
        const { properties, problem } = await this.requestOfText<PropertiesResult>(PropertiesMethod, { controls });
        const files = properties.find(({ name }) => name === property)?.pictureFiles;
        if (!files) {
            throw new Refusal(problem ?? changing());
        }
        return files;
    }

    private refusePicture(error: unknown): void {
        let problem = (error as Error).message;
        if (!(error instanceof Refusal)) {
            this.platform.log(`The form designer couldn't set a picture: ${problem}`);
            problem = isOvertaken(error) ? changing() : problemOf(error);
        }
        this.refusals++;
        this.post({ type: "pictureRefused", version: this.version, problem });
    }

    // a rename typed on the properties' Name line: the page is answered as for an edit.
    private async renameInList(id: number, control: ControlId | null, newName: string): Promise<void> {
        const before = this.version;
        const problem = await this.rename(control, newName);
        this.place = undefined;
        if (problem) {
            this.refusals++;
        }
        this.post({ type: "edited", id, version: this.version, select: [], problem });
        // the line goes back to the name there is, also when the user gave the rename up at a question of the platform's.
        if (problem || this.version === before) {
            this.describing.ask();
        }
    }

    // a rename by F2 or the context menu: the name is asked in a box, which stays while the platform refuses it. The name it begins with is the one the
    // control has once what the user did before is done.
    private async renameInBox(control: ControlId | null): Promise<void> {
        const name = await this.inTurnOfActions(() => this.nameOf(control)).catch(() => "");
        if (!this.canCode || this.disposed) {
            return;
        }

        const prompt = name ? vscode.l10n.t("New name of {0}", name) : vscode.l10n.t("New name");
        await askName(vscode.l10n.t("Rename"), prompt, name, newName => this.inTurnOfActions(async () => {
            this.place = control === null ? null : undefined;
            const problem = await this.rename(control, newName);
            this.place = undefined;
            return problem;
        }));
    }

    // the name in the text as it is; the form's is among its properties.
    private async nameOf(control: ControlId | null): Promise<string> {
        if (control) {
            return this.names.now(control).name;
        }
        const { properties } = await this.requestOfText<PropertiesResult>(PropertiesMethod, { controls: [] });
        return properties.find(property => property.name === NameProperty)?.value ?? "";
    }

    private async rename(control: ControlId | null, newName: string): Promise<string | null> {
        try {
            if (newName === (await this.nameOf(control))) {
                return null;
            }
            return await renameControl(this.flows, this.form, control, newName, to => {
                if (control && to) {
                    this.names.expect(control, to, this.document.getText());
                }
            });
        } catch (error) {
            this.platform.log(`The form designer's rename failed: ${(error as Error).message}`);
            return problemOf(error);
        }
    }

    // goes to the procedure that handles a control's event, which the platform writes when the module has none.
    private async openHandler(control: ControlId | null, event: string | null): Promise<void> {
        if (!this.canCode) {
            return;
        }

        const problem = await openHandler(this.flows, this.form, control, event,
            (uri, at) => showCode(this.platform.uriOf(uri), positionOf(at)));
        this.post({ type: "handled", problem });
    }

    // why the platform can't show the form now, in a sentence, or nothing when it can.
    private async unavailable(): Promise<string | undefined> {
        if (!(await formDocument(this.document.uri))) {
            return noModule();
        }

        const version = this.platform.version();
        return version === undefined ? vscode.l10n.t("The language server isn't running. Open the folder of an RDCore project (.rdproj), and check the rdcore.platformRoot setting.")
            : version === "starting" ? vscode.l10n.t("The language server is starting…")
            : version < PreviewVersion ? vscode.l10n.t("This version of the RDCore platform can't show a form. Install a later one to see this form here.")
            : undefined;
    }

    // a picture that fails is asked for again at once, a few times; then the page is told, and has it asked for when the user needs it.
    private async show(): Promise<void> {
        const { isQuiet } = this;
        this.isQuiet = false;
        for (let attempt = 1; ; attempt++) {
            const { version } = this;
            try {
                const problem = await this.unavailable();
                return problem ? this.sayNotShown(problem) : await this.draw(isQuiet);
            } catch (error) {
                // another text has its own picture to come.
                if (this.version !== version) {
                    return;
                }
                this.platform.log(`The form designer couldn't show the form: ${(error as Error).message}`);
                if (attempt === ShowAttempts) {
                    this.sayNotShown(isOvertaken(error) ? changing() : problemOf(error));
                    return;
                }
            }
        }
    }

    // the page has a sentence above its picture now, which the next answer takes away even when it is the last one told.
    private sayNotShown(problem: string): void {
        this.told = undefined;
        this.post({ type: "notShown", problem });
    }

    private async draw(isQuiet: boolean): Promise<void> {
        const { version } = this;
        const { state } = this.names;
        const result = await this.requestOfText<ShowResult>(ShowMethod, { scale: this.scale, pages: this.pages });
        // a control has another name since: the picture of the text that has it follows.
        if (this.names.state !== state) {
            return;
        }
        const controls = this.names.shown(result.controls);
        this.controls = controlsOn(controls);
        this.controlsVersion = version;
        const shown = { type: "shown", version, panelsFrom: this.panelsFrom, result: { ...result, controls } } as const;
        const answer = JSON.stringify(shown);
        // the same answer again is not told: the page stays as it is, with what it says.
        if (!isQuiet || answer !== this.told) {
            this.told = answer;
            this.post(shown);
        }
    }

    private async describe(): Promise<void> {
        if (await this.unavailable()) {
            return;
        }

        const controls = this.selection;
        const { state } = this.names;
        const result = await this.requestOfText<PropertiesResult>(PropertiesMethod, { controls });
        if (this.names.state === state) {
            this.post({ type: "properties", controls, result });
        }
    }

    // the events of the control selected, or of the form; none for several controls, and nothing is asked for a tab nobody sees.
    private async listEvents(): Promise<void> {
        if (!this.ready || !this.canCode || this.tab !== "events" || !this.panel.visible || this.selection.length > 1 || (await this.unavailable())) {
            return;
        }

        const control = this.selection[0] ?? null;
        const result = await this.requestOfText<EventsResult>(EventsMethod, { control });
        this.post({ type: "events", control, result });
    }

    private failed(error: unknown): void {
        // the text the platform was asked about is no longer the latest: the last picture stays, and the latest text's follows.
        if (isOvertaken(error)) {
            return;
        }

        this.platform.log(`The form designer's request failed: ${(error as Error).message}`);
        this.post({ type: "problem", problem: problemOf(error) });
    }

    // choosing a control shows its lines in the text beside it, when it is open: the designer keeps the focus.
    private revealInText(control: ControlId | undefined): void {
        const range = this.controls.find(other => control && keyOf(other.control) === keyOf(control))?.range;
        if (!range || this.controlsVersion !== this.version) {
            return;
        }

        for (const editor of vscode.window.visibleTextEditors.filter(editor => editor.document === this.document)) {
            const lines = rangeOf(range);
            editor.selection = new vscode.Selection(lines.start, lines.end);
            editor.revealRange(lines, vscode.TextEditorRevealType.InCenterIfOutsideViewport);
        }
    }

    // the user's own move in the text chooses the control there; a selection made by a program (revealInText) has no such kind.
    private textSelected(event: vscode.TextEditorSelectionChangeEvent): void {
        const byUser = event.kind === vscode.TextEditorSelectionChangeKind.Mouse || event.kind === vscode.TextEditorSelectionChangeKind.Keyboard;
        if (event.textEditor.document !== this.document || !byUser || this.controlsVersion !== this.version) {
            return;
        }

        const control = controlAt(this.controls, event.selections[0].active);
        if (control) {
            this.post({ type: "select", control: control.control });
        }
    }

    // the page takes nothing from another origin, and no text of the form: what it shows comes in messages, and the page writes it as text.
    private html(): string {
        const { webview } = this.panel;
        const file = (name: string) => webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, "dist", name)).toString();
        const nonce = randomBytes(16).toString("base64");
        const strings = JSON.stringify(pageStrings()).replace(/</g, "\\u003c");
        return `<!DOCTYPE html>
<html lang="${vscode.env.language}">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${webview.cspSource}; script-src 'nonce-${nonce}'">
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="${file("designer.css")}">
</head>
<body>
<script type="application/json" id="strings">${strings}</script>
<script nonce="${nonce}" src="${file("designer.js")}"></script>
</body>
</html>`;
    }
}

// the platform gives up on drawing a form when it is asked for the same document again: two designers open on one form take turns.
const turns = new Map<string, Promise<void>>();

function inTurn(document: string, run: () => Promise<void>): Promise<void> {
    const mine = (turns.get(document) ?? Promise.resolve()).then(run);
    const settled = mine.catch(() => {}).then(() => {
        if (turns.get(document) === settled) {
            turns.delete(document);
        }
    });
    turns.set(document, settled);
    return mine;
}

/** A request whose answer only matters for the latest state: one runs at a time, and one more follows when it was asked for meanwhile. */
class Latest {
    private running = false;
    private wanted = false;

    constructor(private readonly run: () => Promise<void>, private readonly failed: (error: unknown) => void) {}

    get isRunning(): boolean {
        return this.running;
    }

    ask(): void {
        this.wanted = true;
        if (!this.running) {
            void this.loop();
        }
    }

    /** Asks, unless an answer is on its way. */
    askOnce(): void {
        if (!this.running) {
            this.ask();
        }
    }

    private async loop(): Promise<void> {
        this.running = true;
        while (this.wanted) {
            this.wanted = false;
            try {
                await this.run();
            } catch (error) {
                this.failed(error);
            }
        }
        this.running = false;
    }
}

// the page's own strings, in VS Code's language.
function pageStrings(): PageStrings {
    return {
        form: vscode.l10n.t("Form"),
        controls: vscode.l10n.t("Controls of the form"),
        control: vscode.l10n.t("Control"),
        page: vscode.l10n.t("Page"),
        properties: vscode.l10n.t("Properties"),
        severalControls: vscode.l10n.t("{0} controls"),
        severalValues: vscode.l10n.t("several values"),
        notShown: vscode.l10n.t("{0} (not shown)"),
        drawing: vscode.l10n.t("Drawing the form…"),
        errorAt: vscode.l10n.t("Line {0}: {1}"),
        errors: vscode.l10n.t("Errors in the document"),
        designer: vscode.l10n.t("Form designer"),
        toolbox: vscode.l10n.t("Toolbox"),
        toolHint: vscode.l10n.t("Drag it onto the form, or choose it and draw it there. Double-click, or press Enter, to add it at once."),
        snap: vscode.l10n.t("Snap to grid"),
        showGrid: vscode.l10n.t("Show grid"),
        delete: vscode.l10n.t("Delete (Del)"),
        reset: vscode.l10n.t("Reset {0} to its default"),
        keys: vscode.l10n.t("Tab goes to the next control, the arrow keys move the selection, Shift and an arrow key resize it, Delete removes it, and Escape goes to the list of controls."),
        codeKeys: vscode.l10n.t("Enter or a double-click goes to the control's code, and F2 renames it."),
        layoutKeys: vscode.l10n.t("In a panel that places its controls, the arrow keys move the selection to the next place. Alt and the up arrow select what holds the selection."),
        toolboxWidth: vscode.l10n.t("Width of the toolbox"),
        propertiesWidth: vscode.l10n.t("Width of the properties"),
        byCategory: vscode.l10n.t("By category"),
        byName: vscode.l10n.t("A to Z"),
        events: vscode.l10n.t("Events"),
        oneControl: vscode.l10n.t("Several controls are selected. Select one to see its events."),
        goToHandler: vscode.l10n.t("Go to the procedure of {0}"),
        writeHandler: vscode.l10n.t("Write a procedure for {0}"),
        defaultEvent: vscode.l10n.t("(default)"),
        defaultSpoken: vscode.l10n.t("default event"),
        handled: vscode.l10n.t("has a procedure"),
        fontOf: vscode.l10n.t("{0}: choose a font"),
        changeFont: vscode.l10n.t("Choose {0}…"),
        colorOf: vscode.l10n.t("Color {0}"),
        pickColor: vscode.l10n.t("{0}, {1}: pick a color"),
        choicesOf: vscode.l10n.t("Values of {0}"),
        choosePicture: vscode.l10n.t("Choose a file for {0}…"),
        removePicture: vscode.l10n.t("Remove {0}"),
        fontName: vscode.l10n.t("Name"),
        fontSize: vscode.l10n.t("Size in points"),
        bold: vscode.l10n.t("Bold"),
        italic: vscode.l10n.t("Italic"),
        underline: vscode.l10n.t("Underline"),
        strikethrough: vscode.l10n.t("Strikethrough"),
        sample: vscode.l10n.t("Sample"),
        itemsOf: vscode.l10n.t("{0} of {1}"),
        editItems: vscode.l10n.t("Edit {0}…"),
        itemNumber: vscode.l10n.t("Item"),
        newItem: vscode.l10n.t("New item"),
        cellOf: vscode.l10n.t("{0}, item {1}"),
        newCell: vscode.l10n.t("{0}, new item"),
        moveUp: vscode.l10n.t("Move up"),
        moveDown: vscode.l10n.t("Move down"),
        deleteItem: vscode.l10n.t("Delete"),
        moveUpTip: vscode.l10n.t("Move up (Alt+Up)"),
        moveDownTip: vscode.l10n.t("Move down (Alt+Down)"),
        deleteItemTip: vscode.l10n.t("Delete (Ctrl+Delete)"),
        itemCommands: vscode.l10n.t("Commands of the item"),
        copyRows: vscode.l10n.t("Copy rows"),
        itemKeys: vscode.l10n.t("Enter and the Up and Down keys go to another item, Alt with Up or Down moves it, Ctrl+Delete deletes it, Ctrl+Enter is OK, and Escape is Cancel."),
        ok: vscode.l10n.t("OK"),
        cancel: vscode.l10n.t("Cancel"),
        tabOrder: vscode.l10n.t("Tab order"),
        tabStop: vscode.l10n.t("tab order {0}"),
        renamingForm: vscode.l10n.t("Renaming the form…"),
        waiting: vscode.l10n.t("Waiting for the platform. What you did is done once the form is up to date."),
        textChanged: changing(),
        actionFailed: vscode.l10n.t("The designer couldn't do that: {0}"),
    };
}
