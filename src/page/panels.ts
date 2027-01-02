// How wide the panels beside the drawing are. No page API here, so the tests run it.

/** The least and the greatest width of a panel. */
export interface Limits {
    readonly least: number;
    readonly most: number;
}

/** From the width of the icons to a long name's. */
export const ToolboxLimits: Limits = { least: 36, most: 200 };
export const PropertiesLimits: Limits = { least: 200, most: 480 };

/** Under this width, the toolbox shows its icons only. */
export const NamesFrom = 120;

/** The room the drawing keeps on a narrow editor, for as long as the panels have some to give. */
export const DrawingRoom = 240;

export interface Widths {
    readonly toolbox: number;
    readonly properties: number;
}

export function within({ least, most }: Limits, width: number): number {
    return Math.round(Math.max(least, Math.min(most, width)));
}

/**
 * The widths the panels have in an editor of a width, for those the user gave them: the drawing keeps its room, and the properties give theirs up first,
 * then the toolbox, each down to its least. The toolbox is 0 when there is none.
 */
export function fit(room: number, wanted: Widths, hasToolbox: boolean): Widths {
    const toolbox = hasToolbox ? within(ToolboxLimits, wanted.toolbox) : 0;
    const properties = within(PropertiesLimits, Math.min(wanted.properties, room - DrawingRoom - toolbox));
    return { properties, toolbox: hasToolbox ? within(ToolboxLimits, Math.min(toolbox, room - DrawingRoom - properties)) : 0 };
}
