// What a control of a form is called. The text's name for it changes, by a rename and by its Undo, while the page's selections, drags and requests go on;
// so the page has a key for each control, which never changes, and the editor turns keys into names as it asks the platform, and names into keys as it
// answers the page. No VS Code API here, so the tests run the very same code.
import { type AboutControls, type ControlId, type DropResult, type FormControl, type Move, type ShowResult, isPanelId, keyOf, withControls } from "./designer";

/** The keys and the names of one document's controls. A key is the name the control was first seen with: until something is renamed, they are the same. */
export class Names {
    // the name of each key whose control was renamed.
    private renamed: ReadonlyMap<string, string> = new Map();
    // the names that went with a text, before and after each rename: an Undo or a Redo gives the text back, and the names with it.
    private readonly past = new Map<string, ReadonlyMap<string, string>>();
    private coming: { readonly key: string; readonly name: string; readonly text: string; was?: ReadonlyMap<string, string> } | undefined;

    /** Another object once a control has another name: an answer about the names before it is out of date. */
    get state(): object {
        return this.renamed;
    }

    /** A control's name in the text as it is now. */
    now(control: ControlId): ControlId {
        return { ...control, name: this.renamed.get(control.name) ?? control.name.replace(/'+$/, "") };
    }

    /** The key of the control that has a name in the text as it is now. */
    keyFor(control: ControlId): ControlId {
        // a panel without a name has nothing to rename.
        if (isPanelId(control)) {
            return control;
        }
        const { name, index } = control;
        for (const [key, now] of this.renamed) {
            if (now === name) {
                return { name: key, index };
            }
        }
        // another control has had the name, and keeps it as its key: no name has an apostrophe.
        let key = name;
        while (this.renamed.has(key)) {
            key += "'";
        }
        return { name: key, index };
    }

    /** What to ask the platform, for what the page asked. */
    asked<T extends AboutControls>(params: T): T {
        return withControls(params, control => this.now(control));
    }

    /** The controls of a picture, for the page: with their keys, and their names to show. */
    shown(controls: ShowResult["controls"]): ShowResult["controls"] {
        return controls.map(control => control.control === null ? control : {
            ...control, control: this.keyFor(control.control), parent: control.parent && this.keyFor(control.parent), title: control.label ?? keyOf(control.control),
        } satisfies FormControl);
    }

    /** The slots of a container, for the page. */
    slots(result: DropResult): DropResult {
        const keyed = (moves: readonly Move[]) => moves.map(move => ({ ...move, control: move.control && this.keyFor(move.control) }));
        return { ...result, slots: result.slots.map(slot => ({ ...slot, place: keyed(slot.place), moves: keyed(slot.moves) })) };
    }

    /** An edit about to be applied to a text renames a control: it has its new name from the moment the text changes. */
    expect(control: ControlId, to: ControlId, text: string): void {
        this.coming = { key: control.name, name: to.name, text };
    }

    /** The text changed: by the rename expected, by an Undo of one, or by anything else, which renames nothing. */
    changed(text: string): void {
        const { coming } = this;
        if (!coming || coming.was) {
            this.renamed = this.past.get(text) ?? this.renamed;
            return;
        }

        coming.was = this.renamed;
        // a control deleted meanwhile may have left the name.
        const others = [...this.renamed].map(([key, name]): [string, string] => [key, name === coming.name ? "" : name]);
        this.renamed = new Map([...others, [coming.key, coming.name]]);
        this.past.set(coming.text, coming.was).set(text, this.renamed);
    }

    /** The rename expected was applied, or not. Gives whether names went back for it: another edit had changed the text. */
    settle(applied: boolean): boolean {
        const was = this.coming?.was;
        this.coming = undefined;
        if (applied || !was) {
            return false;
        }
        this.renamed = was;
        this.past.clear();
        return true;
    }
}
