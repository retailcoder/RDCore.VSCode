// A stand-in of the platform's form designer, for the tests of a drag and for trying one by hand (npm run try-designer): it answers the designer's
// requests about a form's text by simple arithmetic, for a few classes. It is no model of RDForms: the platform's own answers are what counts. The
// places it shows for a drop are those the drop gives, because both are the same edit.
import { picture } from "./picture.mjs";

const Panels = ["StackPanel", "WrapPanel", "DockPanel", "GridPanel"];
const Stacking = ["StackPanel", "WrapPanel"];
const Sides = ["Top", "Bottom", "Left", "Right"];
const AnchorSides = ["Left", "Top", "Right", "Bottom"];
// the versions of a designer from which the platform says some things: the editors of sides and of items, and the panels.
const [Format, Layout] = [4, 5];
const Icon = "M2 3h12v10H2zM3 4v8h10V4z";
const Classes = [
    ["CommandButton", "Standard", 96, 32], ["Label", "Standard", 72, 16], ["TextBox", "Standard", 120, 24], ["CheckBox", "Standard", 96, 24], ["ListBox", "Standard", 96, 72],
    ["Line", "Standard", 80, 1], ["Frame", "Containers", 144, 96], ["StackPanel", "Containers", 136, 120], ["WrapPanel", "Containers", 200, 96],
    ["DockPanel", "Containers", 200, 136], ["GridPanel", "Containers", 200, 136],
].map(([className, group, width, height]) => ({ className, label: className, group, width, height, icon: Icon }));
/** Above this many controls, the slots of a container don't say where the others go. */
export const MostMoves = 40;

const isContainer = ({ cls }) => cls === "Form" || cls === "Frame" || Panels.includes(cls);
const number = (node, name, otherwise = 0) => Number(node.attributes[name] ?? otherwise);
const right = box => box.left + box.width;
const bottom = box => box.top + box.height;
const boxOf = (left, top, toRight, toBottom) => ({ left, top, width: Math.max(0, toRight - left), height: Math.max(0, toBottom - top) });
/** The size a control has where no panel gives it one: the one written, or its class's own. */
const ownSize = node => {
    const { width, height } = Classes.find(one => one.className === node.cls) ?? { width: 0, height: 0 };
    return { width: number(node, "Width", width), height: number(node, "Height", height) };
};
const common = (a, b) => boxOf(Math.max(a.left, b.left), Math.max(a.top, b.top), Math.min(right(a), right(b)), Math.min(bottom(a), bottom(b)));

/** The elements of a form's text, with where each is; nothing when it isn't well formed. */
export function parse(text) {
    let root;
    const open = [];
    for (const match of text.matchAll(/<!--[\s\S]*?-->|<(\/?)(\w+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>/g)) {
        const [whole, closes, cls, written, isEmpty] = match;
        if (!cls) {
            continue;
        }
        if (closes) {
            const node = open.pop();
            if (node?.cls !== cls) {
                return undefined;
            }
            node.end = match.index + whole.length;
            continue;
        }
        const parent = open.at(-1) ?? null;
        const node = { cls, parent, children: [], start: match.index, end: match.index + whole.length };
        node.attributes = Object.fromEntries([...written.matchAll(/([\w:]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
        parent?.children.push(node);
        root ??= node;
        if (!isEmpty) {
            open.push(node);
        }
    }
    return open.length === 0 && root?.cls === "Form" ? root : undefined;
}

function write(node, depth = 0) {
    const indent = "  ".repeat(depth);
    const start = `${indent}<${node.cls}${Object.entries(node.attributes).map(([name, value]) => ` ${name}="${value}"`).join("")}`;
    return node.children.length === 0 ? `${start} />\n` : `${start}>\n${node.children.map(child => write(child, depth + 1)).join("")}${indent}</${node.cls}>\n`;
}

const all = node => [node, ...node.children.flatMap(all)];
const unnamed = form => all(form).filter(({ cls, attributes }) => Panels.includes(cls) && !attributes.Name);
const idOf = (form, node) => (node.attributes.Name ? { name: node.attributes.Name, index: null, panel: null } : { name: "", index: null, panel: unnamed(form).indexOf(node) });

function find(form, id) {
    const found = !id ? form : typeof id.panel === "number" ? unnamed(form)[id.panel] : all(form).find(({ attributes }) => attributes.Name === id.name);
    if (!found) {
        throw new Error(`The form has no ${id.name || `panel ${id.panel}`}.`);
    }
    return found;
}

// rows or columns: pixels, or shares of the rest.
function split(text, room) {
    const parts = (text ?? "").split(",").map(part => part.trim()).filter(Boolean);
    const shares = parts.map(part => (part.endsWith("*") ? Number(part.slice(0, -1) || 1) : 0));
    const rest = room - parts.reduce((sum, part, index) => sum + (shares[index] ? 0 : Number(part) || 32), 0);
    return parts.map((part, index) => (shares[index] ? Math.floor(Math.max(0, rest) * shares[index] / shares.reduce((a, b) => a + b, 0)) : Number(part) || 32));
}

/** Where everything is: the box of each element, the part of a container that shows, where its controls count from, and its cells. */
export function layOut(form) {
    const places = new Map();
    const put = (node, bounds, shown) => {
        const place = { bounds, isPlaced: false, cells: [], cell: null };
        places.set(node, place);
        if (!isContainer(node)) {
            return;
        }
        const { left, top, width, height } = bounds;
        const inside = node.cls === "Frame" ? { left: left + 2, top: top + 16, width: width - 4, height: height - 18 } : bounds;
        const padding = number(node, "Padding");
        const area = { left: inside.left + padding, top: inside.top + padding, width: Math.max(0, inside.width - 2 * padding), height: Math.max(0, inside.height - 2 * padding) };
        const client = common(inside, shown);
        Object.assign(place, { client, area });
        const child = (one, box, more) => {
            put(one, box, client);
            Object.assign(places.get(one), more);
        };
        const size = ownSize;

        if (node.cls === "StackPanel") {
            const isAcross = node.attributes.Orientation === "Horizontal";
            let at = isAcross ? area.left : area.top;
            for (const one of node.children) {
                const { Width, Height } = one.attributes;
                // with no size written across the stack, a control is as wide as the stack.
                const stretched = isAcross ? !Height && { height: area.height } : !Width && { width: area.width };
                child(one, { left: isAcross ? at : area.left, top: isAcross ? area.top : at, ...size(one), ...stretched }, { isPlaced: true });
                at += (isAcross ? size(one).width : size(one).height) + number(node, "Spacing");
            }
        } else if (node.cls === "WrapPanel") {
            let [x, y, line] = [area.left, area.top, 0];
            for (const one of node.children) {
                const { width, height } = size(one);
                if (x > area.left && x + width > right(area)) {
                    [x, y, line] = [area.left, y + line + number(node, "Spacing"), 0];
                }
                child(one, { left: x, top: y, width, height }, { isPlaced: true });
                x += width + number(node, "Spacing");
                line = Math.max(line, height);
            }
        } else {
            const [rows, columns] = [split(node.attributes.RowHeights, area.height), split(node.attributes.ColumnWidths, area.width)];
            if (node.cls === "GridPanel" && rows.length + columns.length > 0) {
                const starts = (sizes, from, whole) => (sizes.length ? sizes : [whole]).map((one, index) => ({ from: from + sizes.slice(0, index).reduce((a, b) => a + b, 0), size: one }));
                const across = starts(columns, area.left, area.width);
                place.cells = starts(rows, area.top, area.height).flatMap(row => across.map(column => ({ left: column.from, top: row.from, width: column.size, height: row.size })));
                place.columns = across.length;
            }
            let room = area;
            for (const one of node.children) {
                const { width, height } = size(one);
                const side = node.cls === "DockPanel" && Sides.includes(one.attributes.Dock) ? one.attributes.Dock : undefined;
                if (side) {
                    const box = side === "Top" ? { ...room, height } : side === "Left" ? { ...room, width }
                        : side === "Bottom" ? { ...room, top: bottom(room) - height, height } : { ...room, left: right(room) - width, width };
                    child(one, box, { isPlaced: true, side });
                    room = side === "Top" ? boxOf(room.left, room.top + height, right(room), bottom(room)) : side === "Left" ? boxOf(room.left + width, room.top, right(room), bottom(room))
                        : side === "Bottom" ? { ...room, height: room.height - height } : { ...room, width: room.width - width };
                    continue;
                }
                const cell = place.cells.length ? Math.min(place.cells.length - 1, number(one, "GridRow") * place.columns + number(one, "GridColumn")) : null;
                const corner = cell === null ? area : place.cells[cell];
                child(one, { left: corner.left + number(one, "Left"), top: corner.top + number(one, "Top"), width, height }, { cell });
            }
        }
    };
    const whole = { left: 0, top: 0, width: number(form, "Width"), height: number(form, "Height") };
    put(form, whole, whole);
    return places;
}

function controlOf(form, places, node) {
    const { bounds, client, area, isPlaced, cells, cell, side } = places.get(node);
    const isForm = node === form;
    const id = isForm ? null : idOf(form, node);
    const names = node.children.map(child => child.attributes.Name ?? child.cls).slice(0, 2);
    return {
        control: id, className: node.cls, label: id && !id.name ? `(${node.cls}${names.length ? `: ${names.join(", ")}` : ""}${node.children.length > 2 ? ", …" : ""})` : null,
        parent: !node.parent || node.parent === form ? null : idOf(form, node.parent), page: null, bounds, client: isForm ? null : client ?? null,
        inside: area ? { left: area.left, top: area.top } : null, isShown: true, isContainer: isContainer(node), isPanel: Panels.includes(node.cls),
        placesControls: Stacking.includes(node.cls), cells, cell, canMove: !isForm && !isPlaced, isPlaced, canResize: true,
        handles: side ? [{ Top: "bottom", Bottom: "top", Left: "right", Right: "left" }[side]] : [],
        pages: [], tabs: [], selectedPage: null, standIn: null, tabIndex: null, isTabStop: false,
    };
}

/** The slots of a container for controls that aren't in it any more, with what each does to the text. */
function slotsOf(places, container, rest) {
    const { client, area, cells, columns } = places.get(container);
    const middle = (node, isAcross) => {
        const { bounds } = places.get(node);
        return isAcross ? bounds.left + bounds.width / 2 : bounds.top + bounds.height / 2;
    };
    if (container.cls === "StackPanel") {
        const isAcross = container.attributes.Orientation === "Horizontal";
        const lines = [isAcross ? client.left : client.top, ...rest.map(node => middle(node, isAcross)), isAcross ? right(client) : bottom(client)];
        return lines.slice(1).map((to, index) => ({
            slot: index, index, zone: common(client, isAcross ? boxOf(lines[index], client.top, to, bottom(client)) : boxOf(client.left, lines[index], right(client), to)),
        }));
    }
    if (container.cls === "WrapPanel") {
        const lines = [];
        rest.forEach((node, index) => {
            const { bounds } = places.get(node);
            if (index === 0 || bounds.top !== lines.at(-1).top) {
                lines.push({ top: bounds.top, end: 0, first: index, nodes: [] });
            }
            lines.at(-1).nodes.push(node);
            lines.at(-1).end = Math.max(lines.at(-1).end, bottom(bounds));
        });
        const slots = [];
        let from = client.top;
        for (const { end, first, nodes } of lines) {
            const to = end + number(container, "Spacing") / 2;
            const edges = [client.left, ...nodes.map(node => middle(node, true)), right(client)];
            edges.slice(1).forEach((edge, index) => slots.push({ slot: first + index, index: first + index, zone: common(client, boxOf(edges[index], from, edge, to)) }));
            from = to;
        }
        return [...slots, { slot: rest.length, index: rest.length, zone: common(client, boxOf(client.left, from, right(client), bottom(client))) }];
    }
    const origin = { left: area.left, top: area.top };
    if (container.cls === "DockPanel") {
        const [x, y] = [Math.min(28, client.width / 4), Math.min(28, client.height / 4)];
        const [l, t, r, b] = [client.left, client.top, right(client), bottom(client)];
        const zones = { Top: boxOf(l, t, r, t + y), Bottom: boxOf(l, b - y, r, b), Left: boxOf(l, t + y, l + x, b - y), Right: boxOf(r - x, t + y, r, b - y) };
        return [...Sides.map((side, slot) => ({ slot, side, zone: zones[side] })), { slot: 4, isFree: true, origin, zone: boxOf(l + x, t + y, r - x, b - y) }];
    }
    if (cells.length > 0) {
        return cells.map((cell, slot) => {
            const [row, column] = [Math.floor(slot / columns), slot % columns];
            const zone = boxOf(column === 0 ? client.left : cell.left, row === 0 ? client.top : cell.top,
                column === columns - 1 ? right(client) : right(cell), slot + columns >= cells.length ? bottom(client) : bottom(cell));
            return { slot, isFree: true, origin: { left: cell.left, top: cell.top }, row, column, zone: common(client, zone) };
        });
    }
    return [{ slot: 0, isFree: true, origin, zone: client }];
}

// puts elements in a slot of a container: the edit, and the preview of it.
function drop(nodes, container, rest, slot, boxes, at) {
    const corner = { left: Math.min(...boxes.map(box => box.left)), top: Math.min(...boxes.map(box => box.top)) };
    const isOwn = new Map(nodes.map(node => [node, node.parent === container]));
    const before = [...container.children];
    for (const [index, node] of nodes.entries()) {
        const { attributes } = node;
        for (const name of ["Left", "Top", "Dock", "GridRow", "GridColumn"]) {
            delete attributes[name];
        }
        if (slot.isFree) {
            Object.assign(attributes, slot.row === undefined ? {} : { GridRow: String(slot.row), GridColumn: String(slot.column) },
                { Left: String(at.left + boxes[index].left - corner.left - slot.origin.left), Top: String(at.top + boxes[index].top - corner.top - slot.origin.top) });
        } else if (slot.side) {
            attributes.Dock = slot.side;
        }
        if (node.parent && !isOwn.get(node)) {
            node.parent.children = node.parent.children.filter(one => one !== node);
        }
        node.parent = container;
    }
    const index = slot.index ?? (slot.side ? rest.findLastIndex(({ attributes }) => attributes.Dock) + 1 : rest.length);
    container.children = slot.isFree && nodes.every(node => isOwn.get(node)) ? before : [...rest.slice(0, index), ...nodes, ...rest.slice(index)];
}

// a new control, of the size the user drew or its class's own.
function newNode(form, className, drawn = {}) {
    const own = Classes.find(one => one.className === className);
    const [width, height] = [drawn.width ?? own.width, drawn.height ?? own.height];
    const attributes = { Width: String(width), Height: String(height) };
    if (Panels.includes(className)) {
        return { cls: className, parent: null, children: [], attributes: { ...attributes, Padding: "8", ...(Stacking.includes(className) ? { Spacing: "8" } : {}) } };
    }
    let index = 1;
    while (all(form).some(node => node.attributes.Name === className + index)) {
        index++;
    }
    return { cls: className, parent: null, children: [], attributes: { Name: className + index, Caption: className + index, ...attributes } };
}

const refusal = (classes, container) => (classes.includes("Line") && Stacking.includes(container.cls)
    ? `A Line can't go in a ${container.cls}, which places its controls: a Line goes by its two ends.` : null);

function answerDrop({ text, container: into, controls, className, scale = 1 }) {
    // each slot is tried on a form of its own.
    const start = () => {
        const form = parse(text);
        const container = find(form, into);
        const nodes = className ? [newNode(form, className)] : controls.map(id => find(form, id));
        return { form, container, nodes, rest: container.children.filter(node => !nodes.includes(node)) };
    };
    const { form, container, nodes, rest } = start();
    const problem = refusal(nodes.map(({ cls }) => cls), container);
    if (problem) {
        return { slots: [], backdrop: null, problem };
    }
    const places = layOut(form);
    const sizes = nodes.map(node => places.get(node)?.bounds ?? { left: 0, top: 0, width: number(node, "Width"), height: number(node, "Height") });
    const slots = slotsOf(places, container, rest).map(slot => {
        const { zone, isFree = false, origin = null } = slot;
        if (isFree) {
            const place = nodes.map((node, index) => ({ control: className ? null : controls[index], left: sizes[index].left, top: sizes[index].top, ...ownSize(node) }));
            return { slot: slot.slot, zone, isFree, origin, place, moves: [] };
        }
        const trial = start();
        drop(trial.nodes, trial.container, trial.rest, slot, sizes, { left: 0, top: 0 });
        const after = layOut(trial.form);
        const place = trial.nodes.map((node, index) => ({ control: className ? null : controls[index], ...after.get(node).bounds }));
        const moves = rest.length > MostMoves ? [] : rest.map((node, index) => ({ control: idOf(form, node), was: places.get(node).bounds, ...after.get(trial.rest[index]).bounds }))
            .filter(({ was, ...now }) => ["left", "top", "width", "height"].some(side => was[side] !== now[side])).map(({ was, ...now }) => now);
        return { slot: slot.slot, zone, isFree, origin, place, moves };
    });
    return { slots, backdrop: slots.every(({ isFree }) => isFree) ? null : picture(form, places, scale, container), problem: null };
}

function edited(text, form, select, problem = null) {
    if (problem) {
        return { edits: [], select: [], problem };
    }
    const lines = text.split("\n");
    const newText = write(form);
    const range = { start: { line: 0, character: 0 }, end: { line: lines.length - 1, character: lines.at(-1).length } };
    return { edits: newText === text.replaceAll("\r\n", "\n") ? [] : [{ range, newText }], select: select.map(node => idOf(form, node)), problem: null };
}

// the picture a class has. A value without a point is no path: the form holds the picture itself.
const PictureNames = { CommandButton: "Picture", Form: "Icon" };
const folderOf = uri => new URL(".", uri).href;

// why a path can't be a picture's: it is written as under the project's folder, and has a file there.
function whyNoPicture(path, uri, hasFile) {
    const names = path.split("/");
    return !path.includes(".") ? "A picture is the path of a file, with its extension."
        : path.includes(":") || names[0] === "" || names.includes("..") ? `${path} isn't under the project's folder.`
        : hasFile(folderOf(uri) + names.map(encodeURIComponent).join("/")) ? null : `The project has no file ${path}.`;
}

function answerEdit({ uri, text, action }, hasFile) {
    const form = parse(text);
    const places = layOut(form);
    switch (action.kind) {
        case "place": {
            const nodes = action.moves.map(({ control }) => find(form, control));
            for (const [index, { left, top, width, height }] of action.moves.entries()) {
                const node = nodes[index];
                const was = places.get(node);
                if (node !== form && !was.isPlaced) {
                    const { cells, area } = places.get(node.parent);
                    const corner = was.cell === null ? area : cells[was.cell];
                    Object.assign(node.attributes, { Left: String(left - corner.left), Top: String(top - corner.top) });
                }
                Object.assign(node.attributes, width === was.bounds.width ? {} : { Width: String(width) }, height === was.bounds.height ? {} : { Height: String(height) });
            }
            return edited(text, form, nodes.filter(node => node !== form));
        }
        case "add":
        case "move": {
            const container = find(form, action.container);
            const nodes = action.kind === "add" ? [newNode(form, action.className, action)] : action.controls.map(id => find(form, id));
            const rest = container.children.filter(node => !nodes.includes(node));
            const slots = slotsOf(places, container, rest);
            // with no slot, after the others: in a DockPanel, undocked.
            const slot = typeof action.slot === "number" ? slots.find(one => one.slot === action.slot) : slots.find(one => one.isFree) ?? slots.at(-1);
            const problem = refusal(nodes.map(({ cls }) => cls), container) ?? (slot ? null : "The panel has no such place.");
            if (!problem) {
                const boxes = nodes.map(node => places.get(node)?.bounds ?? { left: 0, top: 0, width: number(node, "Width"), height: number(node, "Height") });
                drop(nodes, container, rest, slot, boxes, action);
            }
            return edited(text, form, nodes, problem);
        }
        case "step": {
            if (!Sides.some(side => side.toLowerCase() === action.direction)) {
                throw new Error(`${action.direction} is no side.`);
            }
            const nodes = action.controls.map(id => find(form, id));
            const [first] = nodes;
            const { parent } = first;
            if (Stacking.includes(parent.cls)) {
                const rest = parent.children.filter(node => !nodes.includes(node));
                const at = parent.children.indexOf(first) + (["left", "top"].includes(action.direction) ? -1 : 1);
                parent.children = [...rest.slice(0, Math.max(0, at)), ...nodes, ...rest.slice(Math.max(0, at))];
            } else {
                nodes.forEach(node => (node.attributes.Dock = Sides.find(side => side.toLowerCase() === action.direction)));
            }
            return edited(text, form, nodes);
        }
        case "delete": {
            for (const node of action.controls.map(id => find(form, id))) {
                node.parent.children = node.parent.children.filter(one => one !== node);
            }
            return edited(text, form, []);
        }
        case "set": {
            const nodes = action.controls.length ? action.controls.map(id => find(form, id)) : [form];
            if (action.property === "Name" && all(form).some(node => node.attributes.Name === action.value)) {
                return edited(text, form, [], `${action.value} is taken.`);
            }
            if (action.value && nodes.every(({ cls }) => PictureNames[cls] === action.property) && nodes.some(({ attributes }) => attributes[action.property] !== action.value)) {
                const problem = whyNoPicture(action.value, uri, hasFile);
                if (problem) {
                    return edited(text, form, [], problem);
                }
            }
            for (const { attributes } of nodes) {
                if (action.items) {
                    attributes.Items = action.items.map(({ values }) => (values.Text ?? "").replace(/[<>&"|]/g, "")).join("|");
                } else if (action.value === null || action.value === "") {
                    delete attributes[action.property];
                } else {
                    attributes[action.property] = action.value.replace(/[<>&"]/g, "");
                }
            }
            return edited(text, form, nodes.filter(node => node !== form));
        }
        default:
            return edited(text, form, [], `The stand-in doesn't do ${action.kind}.`);
    }
}

/** A property as a designer of a version hears of it, as the platform says it: one that doesn't know the sides or the pictures has a text, and one that doesn't know the items can't change them. */
export function knownTo(version, property) {
    if (version >= Format || !["sides", "picture", "items"].includes(property.editor)) {
        return property;
    }
    return property.editor !== "items" ? { ...property, editor: "text", choices: [], pictureFiles: null } : { ...property, editor: "none", isReadOnly: true, items: null };
}

/** A list's items as a table of their texts, numbered by their place in the document. */
function itemsOf(texts) {
    const column = { name: "Text", category: "", description: "", value: "", isDefault: true, editor: "text", choices: [], isReadOnly: false };
    return { columns: [column], rows: texts.map((Text, from) => ({ from, level: 0, values: { Text } })), maxLevel: 0, note: null };
}

function answerProperties({ uri, text, controls, designerVersion = 0 }) {
    const form = parse(text);
    const nodes = controls.length ? controls.map(id => find(form, id)) : [form];
    const names = node => ["Name", ...(Panels.includes(node.cls) ? ["Padding"] : ["Caption"]), "Width", "Height",
        ...(Stacking.includes(node.cls) ? ["Orientation", "Spacing"] : []), ...(node.cls === "GridPanel" ? ["RowHeights", "ColumnWidths"] : []),
        ...(node.parent?.cls === "DockPanel" ? ["Dock"] : []), ...(node.parent?.cls === "GridPanel" ? ["GridRow", "GridColumn"] : []),
        ...(node.parent && !layOut(form).get(node).isPlaced ? ["Left", "Top", "Anchor"] : []), ...(node.cls === "ListBox" ? ["Items"] : []),
        ...(node.cls in PictureNames ? [PictureNames[node.cls]] : [])];
    const choices = { Orientation: ["Vertical", "Horizontal"], Dock: ["None", ...Sides] };
    const shared = names(nodes[0]).filter(name => nodes.every(node => names(node).includes(name)) && (nodes.length === 1 || name !== "Name"));
    return {
        properties: shared.map(name => {
            const value = nodes[0].attributes[name] ?? "";
            const shown = { name, category: "Layout", description: `${name}, as the stand-in has it.`, isDefault: value === "", choices: [], isReadOnly: false };
            const isSame = nodes.every(node => (node.attributes[name] ?? "") === value);
            if (name === "Anchor") {
                const sides = AnchorSides.map(side => ({ value: side, label: side }));
                return knownTo(designerVersion, { ...shown, value: isSame ? value || "Left, Top" : null, editor: "sides", choices: sides });
            }
            if (Object.values(PictureNames).includes(name)) {
                const isHeld = value !== "" && !value.includes(".");
                return knownTo(designerVersion, {
                    ...shown, value: !isSame ? null : isHeld ? "" : value, display: isSame && isHeld ? "(in the form)" : null, editor: "picture",
                    isDefault: nodes.every(node => !node.attributes[name]),
                    pictureFiles: { projectFolder: folderOf(uri), copyFolder: `${folderOf(uri)}assets/`, extensions: name === "Icon" ? ["ico", "cur"] : ["png", "jpg", "jpeg", "gif", "bmp", "ico", "cur"] },
                });
            }
            if (name === "Items") {
                const texts = value.split("|").filter(Boolean);
                return knownTo(designerVersion, {
                    ...shown, value: isSame ? "" : null, editor: "items", display: isSame ? `${texts.length} items` : null, isReadOnly: !isSame, items: isSame ? itemsOf(texts) : null,
                });
            }
            return {
                name, category: ["Name", "Caption"].includes(name) ? "Appearance" : "Layout", description: `${name}, as the stand-in has it.`,
                value: nodes.every(node => (node.attributes[name] ?? "") === value) ? value : null, isDefault: value === "", editor: choices[name] ? "choice" : "text",
                choices: (choices[name] ?? []).map(choice => ({ value: choice, label: choice })), isReadOnly: false,
            };
        }),
        problem: null,
    };
}

// what an older designer doesn't know it shows by its container: the controls of a panel without a name are its parent's.
function withoutUnnamedPanels(controls) {
    const key = id => JSON.stringify(id);
    const panels = new Map(controls.filter(({ control }) => control?.panel != null).map(panel => [key(panel.control), panel]));
    return controls.filter(({ control }) => control?.panel == null).map(control => {
        let { parent, page } = control;
        while (parent && panels.has(key(parent))) {
            ({ parent, page } = panels.get(key(parent)));
        }
        return { ...control, parent, page };
    });
}

function answerShow({ text, scale = 1, designerVersion = 0 }) {
    const form = parse(text);
    if (!form) {
        return { picture: null, controls: [], errors: [], problem: "The stand-in can't read this form." };
    }
    const places = layOut(form);
    const at = offset => {
        const lines = text.slice(0, offset).split("\n");
        return { line: lines.length - 1, character: lines.at(-1).length };
    };
    const controls = all(form).map(node => ({ ...controlOf(form, places, node), range: { start: at(node.start), end: at(node.end) } }));
    return { picture: picture(form, places, scale), errors: [], problem: null, controls: designerVersion < Layout ? withoutUnnamedPanels(controls) : controls };
}

const none = "The stand-in has no code.";
const answers = {
    show: answerShow, drop: answerDrop, edit: answerEdit, properties: answerProperties,
    toolbox: ({ designerVersion = 0 }) => ({ classes: Classes.filter(({ className }) => designerVersion >= Layout || !Panels.includes(className)) }),
    events: () => ({ events: [], problem: none }),
    handler: () => ({ uri: null, position: null, edit: null, problem: none }),
    rename: () => ({ edit: null, select: null, problem: none }),
    newForm: () => ({ name: "", files: [], open: null, problem: none }),
};

/** The stand-in's answer to a request of the designer: rdcore/designer/<name>. It is told whether the project has a file, by its address. */
export function answer(method, params, hasFile = () => true) {
    return answers[method.split("/").at(-1)](params, hasFile);
}
