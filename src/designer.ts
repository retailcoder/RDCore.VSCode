// The form designer's requests, restated from RDCore.SDK.Protocols (the designer's records), and what the designer's editor and its page say to each
// other. No VS Code API and no page API here: the editor, the page and the tests run the very same code.

export const ShowMethod = "rdcore/designer/show";
export const PropertiesMethod = "rdcore/designer/properties";
export const ToolboxMethod = "rdcore/designer/toolbox";
export const EditMethod = "rdcore/designer/edit";
export const HandlerMethod = "rdcore/designer/handler";
export const EventsMethod = "rdcore/designer/events";
export const RenameMethod = "rdcore/designer/rename";
export const NewFormMethod = "rdcore/designer/newForm";
export const DropMethod = "rdcore/designer/drop";

/** The property that names a control: it is changed by the rename, so that the code follows. */
export const NameProperty = "Name";

/** The designer's version on a platform that shows a form, and on one that edits it too. */
export const PreviewVersion = 1;
export const EditingVersion = 2;
/** The version on a platform whose designer reaches the code: handlers, events, rename and new forms. */
export const CodeVersion = 3;
/** The version on a platform whose designer has panels: controls are dragged into them, and a panel may have no name. */
export const LayoutVersion = 5;
/** The version this designer is made for, which every request says: the platform leaves out of its answers what an older designer doesn't know. */
export const OwnVersion = LayoutVersion;

/** A control of a form: its name, and its index in a control array. The form itself is null. */
export interface ControlId {
    readonly name: string;
    readonly index: number | null;
    /** For a panel without a name, its number in the text: good for that text and no other. The name is then empty. */
    readonly panel?: number | null;
}

export type Side = "left" | "top" | "right" | "bottom";

export interface Bounds {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
}

export interface TextPosition {
    readonly line: number;
    readonly character: number;
}

export interface TextRange {
    readonly start: TextPosition;
    readonly end: TextPosition;
}

export interface TextEdit {
    readonly range: TextRange;
    readonly newText: string;
}

export interface FormControl {
    readonly control: ControlId;
    /** The control's name as the text has it, which the editor adds for the page: `control` is the page's key for it (designerNames.ts). */
    readonly title?: string;
    readonly className: string;
    readonly parent: ControlId | null;
    readonly page: number | null;
    readonly bounds: Bounds;
    readonly isShown: boolean;
    readonly isContainer: boolean;
    readonly canMove: boolean;
    readonly canResize: boolean;
    readonly pages: readonly string[];
    readonly selectedPage: number | null;
    readonly standIn: string | null;
    /** Where the control's element is in the text. A platform may leave it out. */
    readonly range?: TextRange | null;
    /** The control's turn in the order of the Tab key, as the form runs, and whether the key stops on it. A platform may leave them out. */
    readonly tabIndex?: number | null;
    readonly isTabStop?: boolean;
    /** Where a container's children count from, in the picture. A platform may leave it out. */
    readonly inside?: { readonly left: number; readonly top: number } | null;
    /** A container's client area, in the picture: inside its border and under its caption or its tabs. A platform may leave it out. */
    readonly client?: Bounds | null;
    /** For a panel without a name, what stands for one in a list: `(StackPanel: cmdOK, cmdCancel)`. */
    readonly label?: string | null;
    /** A panel, with or without a name: its empty places are those of what holds it. */
    readonly isPanel?: boolean;
    /** Whether it decides where all its controls go: nothing snaps in it. */
    readonly placesControls?: boolean;
    /** The cells of a container that has rows and columns, in the picture. */
    readonly cells?: readonly Bounds[];
    /** The cell the control is in, in the cells of what directly holds it. */
    readonly cell?: number | null;
    /** Its container decides its place: it goes from slot to slot, and `canMove` is false. */
    readonly isPlaced?: boolean;
    /** The sides that can be dragged; none when all can. */
    readonly handles?: readonly Side[];
}

/** The form itself, as the platform shows it: a control with no name, whose bounds are its client area, below a menu bar if it has one. */
export interface FormItself extends Omit<FormControl, "control"> {
    readonly control: null;
}

/** The size is the PNG's own: `scale` of its pixels are one of the form's. */
export interface Picture {
    readonly width: number;
    readonly height: number;
    readonly scale: number;
    readonly png: string;
}

export interface DocumentError {
    readonly range: TextRange;
    readonly message: string;
}

export interface SelectedPage {
    readonly control: ControlId;
    readonly page: number;
}

export interface ShowResult {
    readonly picture: Picture | null;
    readonly controls: readonly (FormControl | FormItself)[];
    readonly errors: readonly DocumentError[];
    readonly problem: string | null;
}

export interface PropertyChoice {
    readonly value: string;
    readonly label: string;
}

export interface FormFont {
    readonly name: string;
    /** In points. */
    readonly size: number;
    /** For a reader of the font, it wins over isBold. */
    readonly weight: number;
    readonly isBold: boolean;
    readonly isItalic: boolean;
    readonly isUnderline: boolean;
    readonly isStrikethrough: boolean;
}

export interface FormProperty {
    readonly name: string;
    readonly category: string;
    readonly description: string;
    readonly value: string | null;
    /** The value as a person reads it, such as a font's; a platform gives none for a value that reads well as it is. */
    readonly display?: string | null;
    readonly isDefault: boolean;
    /** A later platform may name one that isn't here. */
    readonly editor: "text" | "number" | "yesNo" | "choice" | "color" | "font" | "sides" | "picture" | "items" | "none" | (string & {});
    readonly choices: readonly PropertyChoice[];
    readonly isReadOnly: boolean;
    /** The font of a font property, on a platform that edits it: nothing when the controls differ. */
    readonly font?: FormFont | null;
    /** The items of a collection, on a platform that edits them: nothing when the controls differ. */
    readonly items?: DesignerItems | null;
    /** The files that can be a picture's, whose value is a path; none for a form of no project, where a path can only be typed. */
    readonly pictureFiles?: PictureFiles | null;
}

/** Where the picture files of a project are. The designer copies a file from outside the project itself, and takes its copy back when the path is refused. */
export interface PictureFiles {
    /** The address of the folder that the path of a picture starts from. */
    readonly projectFolder: string;
    /** The address of the folder, in the project's, that a file from outside it is copied to. It may not be there yet. */
    readonly copyFolder: string;
    /** The extensions of the files the property takes, without a dot. */
    readonly extensions: readonly string[];
}

/** The items of a collection as a table: the columns, each as a property, and a row for each item. */
export interface DesignerItems {
    readonly columns: readonly FormProperty[];
    readonly rows: readonly DesignerItem[];
    /** The highest level of an item: 0 where no item is under another. */
    readonly maxLevel: number;
    readonly note: string | null;
}

export interface DesignerItem {
    /** The item's number in the document, by which the platform keeps what no column shows; null for a new one. */
    readonly from: number | null;
    readonly level: number;
    /** By the name of the column. Null is a value the item isn't given; one left out of an action stays as the document has it. */
    readonly values: Readonly<Record<string, string | null>>;
}

export interface PropertiesResult {
    readonly properties: readonly FormProperty[];
    readonly problem: string | null;
}

export interface ToolboxClass {
    readonly className: string;
    readonly label: string;
    readonly group: string;
    readonly width: number;
    readonly height: number;
    /** SVG path data in a box of 16 by 16; empty, or not there, from a platform that sends no icons. */
    readonly icon?: string;
}

export interface Move extends Bounds {
    readonly control: ControlId | null;
}

export type EditAction =
    | { readonly kind: "place"; readonly moves: readonly Move[] }
    | {
        readonly kind: "add"; readonly className: string; readonly container: ControlId | null; readonly page: number | null;
        readonly left: number; readonly top: number; readonly width: number | null; readonly height: number | null;
        /** Where in the container, on a platform that has panels; with none, after the others. */
        readonly slot?: number | null;
    }
    // to a slot of a container; left and top are those of the box around the controls, and count in a free slot.
    | {
        readonly kind: "move"; readonly controls: readonly ControlId[]; readonly container: ControlId | null; readonly page: number | null;
        readonly slot: number; readonly left: number; readonly top: number;
    }
    | { readonly kind: "step"; readonly controls: readonly ControlId[]; readonly direction: Side }
    | { readonly kind: "delete"; readonly controls: readonly ControlId[] }
    // a font or a collection is set whole, with no value; with neither, the property goes back to its default.
    | { readonly kind: "set"; readonly controls: readonly ControlId[]; readonly property: string; readonly value: string | null; readonly font?: FormFont; readonly items?: readonly DesignerItem[] };

export interface EditResult {
    readonly edits: readonly TextEdit[];
    readonly select: readonly ControlId[];
    readonly problem: string | null;
}

/** A place in a container where the dragged controls can go. */
export interface DropSlot {
    readonly slot: number;
    /** Where the mouse means it. */
    readonly zone: Bounds;
    /** Whether the controls go where they are let go, from `origin`, and not where the container decides. */
    readonly isFree: boolean;
    readonly origin: { readonly left: number; readonly top: number } | null;
    /** Where the controls land, in the order they were asked about. */
    readonly place: readonly Move[];
    /** Where the others go; none when the container has too many. */
    readonly moves: readonly Move[];
}

/** Where controls can go in a container: the first slot whose zone has the mouse is the one meant. */
export interface DropResult {
    readonly slots: readonly DropSlot[];
    /** Why the controls can't go there. */
    readonly problem: string | null;
    /** The part of the container that shows, without the controls in it: with it they are seen making room, and without it outlines say where they go. */
    readonly backdrop?: Picture | null;
}

export interface ToolboxResult {
    readonly classes: readonly ToolboxClass[];
}

/** Where a handler is, and the edit that writes it when the module has none. */
export interface HandlerResult {
    readonly uri: string | null;
    readonly position: TextPosition | null;
    // an LSP WorkspaceEdit, which the language client applies.
    readonly edit: object | null;
    /** The version of the module the position and the edit are of: null when it isn't open, and left out by a platform that doesn't say. */
    readonly version?: number | null;
    readonly problem: string | null;
}

export interface FormEvent {
    readonly name: string;
    readonly description: string;
    readonly isDefault: boolean;
    /** Whether the module has the procedure already. */
    readonly isHandled: boolean;
}

export interface EventsResult {
    readonly events: readonly FormEvent[];
    readonly problem: string | null;
}

/** What renaming a control, or the form, changes, and the control under its new name. */
export interface RenameResult {
    // an LSP WorkspaceEdit of document changes, the versions included: renaming the form renames its files.
    readonly edit: object | null;
    readonly select: ControlId | null;
    readonly problem: string | null;
}

/** The fields of a request that name controls, whichever the request is. */
export interface AboutControls {
    readonly control?: ControlId | null;
    readonly controls?: readonly ControlId[];
    readonly pages?: readonly SelectedPage[];
    readonly container?: ControlId | null;
    readonly action?: EditAction;
}

/** A request about the same controls under other ids. */
export function withControls<T extends AboutControls>(params: T, to: (control: ControlId) => ControlId): T {
    const { control, controls, pages, container, action } = params;
    return {
        ...params,
        ...(control && { control: to(control) }),
        ...(controls && { controls: controls.map(to) }),
        ...(pages && { pages: pages.map(chosen => ({ ...chosen, control: to(chosen.control) })) }),
        ...(container && { container: to(container) }),
        ...(action && { action: actionWith(action, to) }),
    };
}

function actionWith(action: EditAction, to: (control: ControlId) => ControlId): EditAction {
    switch (action.kind) {
        case "place":
            return { ...action, moves: action.moves.map(move => ({ ...move, control: move.control && to(move.control) })) };
        case "add":
            return { ...action, container: action.container && to(action.container) };
        case "move":
            return { ...action, controls: action.controls.map(to), container: action.container && to(action.container) };
        default:
            return { ...action, controls: action.controls.map(to) };
    }
}

export function isPanelId(control: ControlId | null | undefined): boolean {
    return typeof control?.panel === "number";
}

/** Whether a request names a panel by its number. */
export function namesPanel(params: AboutControls): boolean {
    let found = false;
    withControls(params, control => {
        found ||= isPanelId(control);
        return control;
    });
    return found;
}

/** Whether the panels of a text keep their numbers through an action: it writes values only, and none that names a panel. */
export function keepsPanels(action: EditAction): boolean {
    return action.kind === "place" || (action.kind === "set" && action.property !== NameProperty);
}

/** The folded groups of the toolbox and the properties once one is folded or opened. */
export function withFold(folded: readonly string[], group: string, isFolded: boolean): string[] {
    const others = folded.filter(other => other !== group);
    return isFolded ? [...others, group] : others;
}

/** The font to set for what a dialog gave, over the font there was: the weight stays unless bold was changed, and then it is bold's or normal's. */
export function fontToSet(was: FormFont | null, chosen: Omit<FormFont, "weight">): FormFont {
    return { ...chosen, weight: was && was.isBold === chosen.isBold ? was.weight : chosen.isBold ? 700 : 400 };
}

/** The number shown beside a control in the tab order: nothing for one the Tab key passes by. */
export function tabNumber(control: Pick<FormControl, "tabIndex" | "isTabStop">): number | undefined {
    return control.isTabStop && typeof control.tabIndex === "number" ? control.tabIndex : undefined;
}

export interface NewFile {
    readonly uri: string;
    readonly text: string;
}

/** A new form's name, the one proposed or given, its files, none when only proposing, and its document to open. */
export interface NewFormResult {
    readonly name: string;
    readonly files: readonly NewFile[];
    readonly open: string | null;
    readonly problem: string | null;
}

/** The page's own words, in VS Code's language; {0} is a place for a value. */
export type PageStrings = Readonly<Record<
    | "form"
    | "controls"
    | "control"
    | "page"
    | "properties"
    | "severalControls"
    | "severalValues"
    | "notShown"
    | "drawing"
    | "errorAt"
    | "errors"
    | "designer"
    | "toolbox"
    | "toolHint"
    | "snap"
    | "showGrid"
    | "delete"
    | "reset"
    | "keys"
    | "codeKeys"
    | "layoutKeys"
    | "toolboxWidth"
    | "propertiesWidth"
    | "byCategory"
    | "byName"
    | "events"
    | "oneControl"
    | "goToHandler"
    | "writeHandler"
    | "defaultEvent"
    | "defaultSpoken"
    | "handled"
    | "fontOf"
    | "changeFont"
    | "colorOf"
    | "pickColor"
    | "choicesOf"
    | "choosePicture"
    | "removePicture"
    | "fontName"
    | "fontSize"
    | "bold"
    | "italic"
    | "underline"
    | "strikethrough"
    | "sample"
    | "itemsOf"
    | "editItems"
    | "itemNumber"
    | "newItem"
    | "cellOf"
    | "newCell"
    | "moveUp"
    | "moveDown"
    | "deleteItem"
    | "moveUpTip"
    | "moveDownTip"
    | "deleteItemTip"
    | "itemCommands"
    | "copyRows"
    | "itemKeys"
    | "ok"
    | "cancel"
    | "tabOrder"
    | "tabStop"
    | "renamingForm"
    | "waiting"
    | "textChanged" | "actionFailed", string>>;

/** The tabs of the side panel: the properties by category, the properties by name, and the events. */
export type PanelTab = "category" | "name" | "events";

/** What the user made of the panels beside the drawing, kept from one form and one session to the next. */
export interface Panels {
    /** The widths, in pixels. */
    readonly toolbox: number;
    readonly properties: number;
    readonly tab: PanelTab;
    /** Whether moves and sizes snap to the grid, and whether its dots show. */
    readonly snap: boolean;
    readonly grid: boolean;
}

export const DefaultPanels: Panels = { toolbox: 140, properties: 290, tab: "category", snap: true, grid: true };

/** What the page asks of the editor. In both directions a control is the page's key for it, which a rename doesn't change (designerNames.ts). */
export type FromPage =
    | { readonly type: "ready"; readonly scale: number }
    | { readonly type: "scale"; readonly scale: number }
    | { readonly type: "select"; readonly controls: readonly ControlId[]; readonly reveal: boolean }
    | { readonly type: "page"; readonly control: ControlId; readonly page: number }
    // `was` are the items a dialog was opened with, for an action that sets items; the version is that of the text
    // of the page's picture.
    | { readonly type: "edit"; readonly id: number; readonly action: EditAction; readonly version: number; readonly was?: DesignerItems }
    // where the dragged controls, or a new control of a class, can go in a container.
    | {
        readonly type: "drop"; readonly id: number; readonly container: ControlId | null; readonly page: number | null;
        readonly controls: readonly ControlId[]; readonly className: string | null;
    }
    // the user chooses a file for a picture, in VS Code's dialog; the version is that of an edit.
    | { readonly type: "browse"; readonly controls: readonly ControlId[]; readonly property: string; readonly version: number }
    | { readonly type: "handler"; readonly control: ControlId | null; readonly event: string | null }
    | { readonly type: "rename"; readonly id: number; readonly control: ControlId | null; readonly newName: string }
    | { readonly type: "askName"; readonly control: ControlId | null }
    | { readonly type: "fold"; readonly group: string; readonly folded: boolean }
    | { readonly type: "panels"; readonly panels: Partial<Panels> }
    // the property the user is on while the form is renamed: VS Code opens another page for it, which goes on from there.
    | { readonly type: "place"; readonly property: string }
    | { readonly type: "openText"; readonly at: TextPosition | null }
    // an action waits for the picture of the latest text: one that isn't on its way is asked for.
    | { readonly type: "picture" }
    // the user is back in the designer or its window, and neither drags nor types: a file of the form may have changed.
    | { readonly type: "look" }
    // the answer to "commit", after what it made the page ask, and after what waited for a picture.
    | { readonly type: "committed" };

/** What the editor tells the page. A picture carries the version of the text it shows, and an answered edit the version it left the text at. */
export type ToPage =
    | { readonly type: "platform"; readonly canEdit: boolean; readonly canCode: boolean; readonly canLayOut?: boolean }
    // the panels have had their numbers since `panelsFrom`, a version of the text.
    | { readonly type: "shown"; readonly version: number; readonly panelsFrom?: number; readonly result: ShowResult }
    // the text is another one, whatever changed it: the page's picture is out of date until the one of this version, or of a later one.
    | { readonly type: "changed"; readonly version: number }
    // the platform gave no picture of the text, and isn't asked again before the page needs one.
    | { readonly type: "notShown"; readonly problem: string }
    | { readonly type: "slots"; readonly id: number; readonly result: DropResult }
    | { readonly type: "problem"; readonly problem: string | null }
    // why a picture chosen in VS Code's dialog isn't the property's, and the version of the text then.
    | { readonly type: "pictureRefused"; readonly version: number; readonly problem: string }
    | { readonly type: "properties"; readonly controls: readonly ControlId[]; readonly result: PropertiesResult }
    | { readonly type: "toolbox"; readonly classes: readonly ToolboxClass[] }
    | { readonly type: "events"; readonly control: ControlId | null; readonly result: EventsResult }
    | { readonly type: "edited"; readonly id: number; readonly version: number; readonly select: readonly ControlId[]; readonly problem: string | null }
    | { readonly type: "select"; readonly control: ControlId }
    | { readonly type: "folded"; readonly groups: readonly string[] }
    | { readonly type: "panels"; readonly panels: Panels }
    // where the user goes on in a page that follows another: on a property, or on the drawing. A page made again after it was hidden gets the selection too.
    | { readonly type: "resume"; readonly property: string | null; readonly controls?: readonly ControlId[] }
    // what came of going to a handler: the platform's refusal, or nothing when it worked.
    | { readonly type: "handled"; readonly problem: string | null }
    // the editor's context menu asks to rename what is selected.
    | { readonly type: "askRename" }
    // VS Code's window has the focus again, wherever in it the keyboard is.
    | { readonly type: "windowBack" }
    // the user is about to leave the designer: what is typed and not entered yet is entered.
    | { readonly type: "commit" };

/**
 * The designer's version a language server announces in its initialize result (capabilities.experimental.designer.version): 0 when it has none, as an
 * older platform.
 */
export function designerVersion(capabilities: unknown): number {
    const experimental = (capabilities as { experimental?: { designer?: { version?: unknown } } } | undefined)?.experimental;
    const version = experimental?.designer?.version;
    return typeof version === "number" ? version : 0;
}

/** Whether an LSP WorkspaceEdit was made from another version of an open document than the one there is now. */
export function isStale(edit: object, versionOf: (uri: string) => number | undefined): boolean {
    const { documentChanges } = edit as { documentChanges?: readonly { textDocument?: { uri: string; version: number | null } }[] };
    return (documentChanges ?? []).some(({ textDocument }) => {
        const now = textDocument && versionOf(textDocument.uri);
        return now !== undefined && typeof textDocument!.version === "number" && textDocument!.version !== now;
    });
}

/** A control as one string, to compare it and to keep it in a map. */
export function keyOf(control: ControlId | null): string {
    return control === null ? "" : isPanelId(control) ? `#${control.panel}` : control.index === null || control.index === undefined ? control.name : `${control.name}(${control.index})`;
}

/** The control as the user knows it. */
export function titleOf(control: FormControl): string {
    return control.title ?? control.label ?? keyOf(control.control);
}

/** The URI an LSP WorkspaceEdit renames a file to, or nothing when it doesn't rename that file. */
export function movedTo(edit: object, isFile: (uri: string) => boolean): string | undefined {
    const { documentChanges } = edit as { documentChanges?: readonly { kind?: string; oldUri?: string; newUri?: string }[] };
    return documentChanges?.find(({ kind, oldUri }) => kind === "rename" && isFile(oldUri!))?.newUri;
}

/** The path of a form's document from its module's (.rdform to .xaml), or of its module from its document's; nothing for another file. */
export function otherHalf(path: string): string | undefined {
    return /\.rdform$/i.test(path) ? path.replace(/\.rdform$/i, ".xaml")
        : /\.xaml$/i.test(path) ? path.replace(/\.xaml$/i, ".rdform")
        : undefined;
}

/** The controls on a form, without the form itself. */
export function controlsOn(shown: ShowResult["controls"]): FormControl[] {
    return shown.filter(control => control.control !== null);
}

function isBefore(a: TextPosition, b: TextPosition): boolean {
    return a.line < b.line || (a.line === b.line && a.character < b.character);
}

/** The innermost control whose element has a position of the text, or nothing when the position is in no control's. */
export function controlAt(controls: readonly FormControl[], position: TextPosition): FormControl | undefined {
    let found: FormControl | undefined;
    for (const control of controls) {
        const range = control.range;
        if (range && !isBefore(position, range.start) && !isBefore(range.end, position)
            && (!found?.range || !isBefore(range.start, found.range.start))) {
            found = control;
        }
    }
    return found;
}

/** The pages asked of the platform once a page is chosen: one for each control, the last chosen. */
export function withPage(pages: readonly SelectedPage[], control: ControlId, page: number): SelectedPage[] {
    return [...pages.filter(other => keyOf(other.control) !== keyOf(control)), { control, page }];
}
