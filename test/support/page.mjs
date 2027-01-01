// Runs the designer's page as it is built (dist/designer.js) over a small stand-in of the browser's DOM: only what the page uses, with focus, typing and
// events as a browser has them. It has no layout and no styles, so what is seen on screen isn't tested here.
import * as fs from "node:fs";
import vm from "node:vm";

class Event {
    constructor(type, init = {}) {
        Object.assign(this, { ctrlKey: false, shiftKey: false, altKey: false, metaKey: false, button: 0, detail: 1, bubbles: true }, init, { type, defaultPrevented: false, stopped: false });
    }
    preventDefault() {
        this.defaultPrevented = true;
    }
    stopPropagation() {
        this.stopped = true;
    }
}

class Target {
    listeners = [];
    parent = null;

    addEventListener(type, listener, options) {
        this.listeners.push({ type, listener, capture: options === true || options?.capture === true });
    }

    removeEventListener(type, listener) {
        this.listeners = this.listeners.filter(one => one.type !== type || one.listener !== listener);
    }

    fire(type, init) {
        const event = new Event(type, init);
        event.target ??= this;
        const path = [];
        for (let target = this; target; target = event.bubbles ? target.parent : null) {
            path.push(target);
        }
        for (const [targets, capture] of [[[...path].reverse(), true], [path, false]]) {
            for (const target of targets) {
                if (!event.stopped) {
                    for (const one of target.listeners.filter(one => one.type === type && one.capture === capture)) {
                        one.listener(event);
                    }
                }
            }
        }
        return event;
    }
}

const dataName = name => `data-${String(name).replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`)}`;

// a selector of the page: a list of compounds of a tag, classes, an id and attributes.
function matches(element, selector) {
    return selector.split(",").some(one => (one.trim().match(/^[\w-]+|\.[\w-]+|#[\w-]+|\[[^\]]+\]/g) ?? []).every(part => {
        if (part.startsWith(".")) {
            return element.classList.contains(part.slice(1));
        }
        if (part.startsWith("#")) {
            return element.id === part.slice(1);
        }
        if (part.startsWith("[")) {
            const [, name, value] = part.match(/^\[([\w-]+)(?:="(.*)")?\]$/);
            return element.attributes.has(name) && (value === undefined || element.attributes.get(name) === value);
        }
        return element.tagName === part.toUpperCase();
    }));
}

class Element extends Target {
    attributes = new Map();
    children = [];
    style = {};
    text = "";
    hidden = false;
    scrollTop = 0;
    offsetWidth = 0;
    scrollLeft = 0;
    offsetLeft = 0;
    /** A picture is there at once. */
    async decode() {}
    /** A copy, as far as a test sees one. */
    cloneNode() {
        return new Element(this.document, this.tagName);
    }
    /** Nothing is drawn here. */
    getContext() {
        return { drawImage() {} };
    }
    offsetHeight = 0;
    clientWidth = 0;
    scrollWidth = 0;

    constructor(document, tag) {
        super();
        this.document = document;
        this.tagName = tag.toUpperCase();
        this.dataset = new Proxy({}, {
            get: (_, name) => this.attributes.get(dataName(name)),
            set: (_, name, value) => (this.setAttribute(dataName(name), value), true),
        });
        const classes = () => (this.attributes.get("class") ?? "").split(" ").filter(Boolean);
        this.classList = {
            contains: name => classes().includes(name),
            add: (...names) => this.setAttribute("class", [...new Set([...classes(), ...names])].join(" ")),
            remove: (...names) => this.setAttribute("class", classes().filter(one => !names.includes(one)).join(" ")),
            toggle: (name, on = !classes().includes(name)) => (on ? this.classList.add(name) : this.classList.remove(name)),
        };
    }

    setAttribute(name, value) {
        this.attributes.set(name, String(value));
    }
    removeAttribute(name) {
        this.attributes.delete(name);
    }
    getAttribute(name) {
        return this.attributes.get(name) ?? null;
    }
    get id() {
        return this.attributes.get("id") ?? "";
    }
    get tabIndex() {
        return Number(this.attributes.get("tabindex") ?? -1);
    }
    set tabIndex(value) {
        this.setAttribute("tabindex", value);
    }
    get src() {
        return this.attributes.get("src") ?? "";
    }
    set src(value) {
        this.setAttribute("src", value);
    }

    get textContent() {
        return this.text + this.children.map(child => child.textContent).join("");
    }
    set textContent(value) {
        this.replaceChildren();
        this.text = String(value);
    }

    adopt(node) {
        if (typeof node === "string") {
            const text = new Element(this.document, "#text");
            text.text = node;
            node = text;
        }
        node.remove();
        node.parent = this;
        return node;
    }
    append(...nodes) {
        for (const node of nodes) {
            this.children.push(this.adopt(node));
        }
    }
    prepend(...nodes) {
        this.children.unshift(...nodes.map(node => this.adopt(node)));
    }
    insertBefore(node, next) {
        const adopted = this.adopt(node);
        this.children.splice(next ? this.children.indexOf(next) : this.children.length, 0, adopted);
    }
    get parentElement() {
        return this.parent instanceof Element ? this.parent : null;
    }
    after(node) {
        const adopted = this.parent.adopt(node);
        this.parent.children.splice(this.parent.children.indexOf(this) + 1, 0, adopted);
    }
    remove() {
        if (this.parent) {
            this.document.removed?.(this);
            // the focus of what is taken off the page is the page's body.
            if (this.contains(this.document.activeElement)) {
                this.document.activeElement = this.document.body;
            }
            this.parent.children.splice(this.parent.children.indexOf(this), 1);
            this.parent = null;
        }
    }
    replaceChildren(...nodes) {
        for (const child of [...this.children]) {
            child.remove();
        }
        this.text = "";
        this.append(...nodes);
    }

    get nextElementSibling() {
        return this.parent?.children[this.parent.children.indexOf(this) + 1] ?? null;
    }
    contains(node) {
        for (; node; node = node.parent) {
            if (node === this) {
                return true;
            }
        }
        return false;
    }
    matches(selector) {
        return matches(this, selector);
    }
    closest(selector) {
        for (let node = this; node instanceof Element; node = node.parent) {
            if (node.matches(selector)) {
                return node;
            }
        }
        return null;
    }
    querySelectorAll(selector) {
        return this.children.flatMap(child => [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
    }
    querySelector(selector) {
        return this.querySelectorAll(selector)[0] ?? null;
    }

    get focusable() {
        return ["INPUT", "SELECT", "BUTTON"].includes(this.tagName) || this.attributes.has("tabindex");
    }
    focus() {
        const { document } = this;
        const old = document.activeElement;
        if (old === this || !this.focusable || !document.body.contains(this)) {
            return;
        }
        old.commit?.();
        document.activeElement = document.body;
        old.fire("blur", { bubbles: false });
        old.fire("focusout");
        document.activeElement = this;
        this.fire("focus", { bubbles: false });
        this.fire("focusin");
    }
    blur() {
        const { document } = this;
        if (document.activeElement !== this) {
            return;
        }
        this.commit?.();
        document.activeElement = document.body;
        this.fire("blur", { bubbles: false });
        this.fire("focusout");
    }
    getBoundingClientRect() {
        return { x: 0, y: 0, left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    }
    scrollIntoView() {}
    /** As a browser, for a finger that is up. */
    setPointerCapture() {
        if (!this.document.isPressed) {
            throw new Error("NotFoundError");
        }
    }
}

class Input extends Element {
    current = "";
    dirty = false;
    selectionStart = 0;
    selectionEnd = 0;

    get value() {
        return this.current;
    }
    set value(value) {
        this.current = String(value);
        this.dirty = false;
        this.selectionStart = this.selectionEnd = this.current.length;
    }
    get type() {
        return this.attributes.get("type") ?? "text";
    }
    get checked() {
        return this.isChecked ?? this.attributes.has("checked");
    }
    set checked(value) {
        this.isChecked = value;
    }
    select() {
        this.setSelectionRange(0, this.current.length);
    }
    setSelectionRange(start, end) {
        this.selectionStart = start;
        this.selectionEnd = end;
    }
    /** What the user types goes where the selection is. */
    insert(text) {
        if (this.readOnly) {
            return;
        }
        this.current = this.current.slice(0, this.selectionStart) + text + this.current.slice(this.selectionEnd);
        this.selectionStart = this.selectionEnd = this.selectionStart + text.length;
        this.dirty = true;
        this.fire("input");
    }
    commit() {
        if (this.dirty) {
            this.dirty = false;
            this.fire("change");
        }
    }
}

class Select extends Element {
    selected = 0;

    get options() {
        return this.children.filter(child => child.tagName === "OPTION");
    }
    get selectedIndex() {
        return this.selected < this.options.length ? this.selected : -1;
    }
    set selectedIndex(index) {
        this.selected = index;
    }
    get value() {
        return this.options[this.selectedIndex]?.value ?? "";
    }
    set value(value) {
        this.selected = this.options.findIndex(option => option.value === value);
    }
    replaceChildren(...nodes) {
        super.replaceChildren(...nodes);
        this.selected = 0;
    }
}

// a modal dialog: it opens over the page, and Escape asks it to close (key).
class Dialog extends Element {
    showModal() {
        this.setAttribute("open", "");
    }
    get open() {
        return this.attributes.has("open");
    }
    close() {
        if (this.open) {
            this.removeAttribute("open");
            this.fire("close", { bubbles: false });
        }
    }
}

/** A page, as VS Code loads it, with the state it kept when there is one, in an editor of a width; `onPost` hears what it asks of the editor. */
export function loadPage({ state, onPost, width = 1200, focused = true } = {}) {
    const document = {
        createElement: tag => new (tag === "input" ? Input : tag === "select" ? Select : tag === "dialog" ? Dialog : Element)(document, tag),
        createElementNS: (namespace, tag) => Object.assign(new Element(document, tag), { namespaceURI: namespace }),
        getElementById: id => document.body.querySelector(`#${id}`),
        querySelectorAll: selector => document.body.querySelectorAll(selector),
        hasFocus: () => focused,
    };
    const window = Object.assign(new Target(), { devicePixelRatio: 1, innerWidth: width });
    document.body = document.createElement("body");
    document.body.parent = window;
    document.activeElement = document.body;

    // the page's own words: each is its key.
    const strings = document.createElement("script");
    strings.setAttribute("id", "strings");
    strings.textContent = JSON.stringify(Object.fromEntries(["form", "controls", "control", "page", "properties", "severalControls", "severalValues", "notShown", "drawing",
        "errorAt", "errors", "designer", "toolbox", "toolHint", "snap", "showGrid", "delete", "reset", "keys", "codeKeys", "layoutKeys", "toolboxWidth", "propertiesWidth", "byCategory", "byName", "events", "oneControl", "goToHandler", "writeHandler", "defaultEvent", "defaultSpoken", "handled",
        "fontOf", "changeFont", "colorOf", "pickColor", "choicesOf", "choosePicture", "removePicture", "fontName", "fontSize", "bold", "italic", "underline", "strikethrough", "sample", "ok", "cancel", "tabOrder", "tabStop", "renamingForm",
        "itemsOf", "editItems", "itemNumber", "newItem", "cellOf", "newCell", "moveUp", "moveDown", "deleteItem", "moveUpTip", "moveDownTip", "deleteItemTip", "itemCommands", "copyRows", "itemKeys", "waiting", "textChanged", "actionFailed"].map(key => [key, key])));
    document.body.append(strings);

    const posted = [];
    let broken;
    // who watches the size of what: nothing has one here, so a test says what changed.
    const watched = [];
    class ResizeObserver {
        constructor(changed) {
            this.observe = element => watched.push({ element, changed });
        }
    }
    let kept = state;
    const copied = [];
    const navigator = { clipboard: { writeText: async text => void copied.push(text) } };
    function Option(label, value = label) {
        const option = document.createElement("option");
        option.textContent = label;
        option.value = value;
        return option;
    }
    vm.runInNewContext(fs.readFileSync(new URL("../../dist/designer.js", import.meta.url), "utf8"), {
        document, window, navigator, Option, ResizeObserver, HTMLInputElement: Input, setTimeout: run => setImmediate(run),
        // a copy of each message, made in this realm, as a message is one.
        acquireVsCodeApi: () => ({ postMessage(message) {
                if (message.type === broken) {
                    broken = undefined;
                    throw new Error("boom");
                }
                const copy = JSON.parse(JSON.stringify(message));
                posted.push(copy);
                onPost?.(copy);
            }, getState: () => kept, setState: now => (kept = now) }),
    });

    const all = selector => document.body.querySelectorAll(selector);
    const one = selector => all(selector)[0] ?? null;
    let pressed = null;
    let at = { clientX: 0, clientY: 0 };
    // as in a browser: what is taken out of the page under the mouse, even to be put back at once, gets no click.
    let lost = false;
    document.removed = node => (lost ||= pressed !== null && node.contains(pressed));
    // a press gives the focus to the nearest element that takes it, once the page has heard of the press.
    const press = (element, init = {}) => {
        pressed = element;
        document.isPressed = true;
        lost = false;
        at = { clientX: 0, clientY: 0 };
        element.fire("pointerdown", { ...at, ...init });
        if (element.fire("mousedown", { ...at, ...init }).defaultPrevented) {
            return;
        }
        for (let target = element; target instanceof Element; target = target.parent) {
            if (target.focusable) {
                target.focus();
                break;
            }
        }
    };
    const release = (init = {}) => {
        const element = pressed;
        pressed = null;
        element.fire("pointerup", { ...at, ...init });
        document.isPressed = false;
        // a disabled button hears no click.
        if (!lost && !element.disabled) {
            element.fire("click", init);
        }
    };
    return {
        document, posted, one, all, press, release,
        /** The next message of a type can't be sent. */
        breakPost: type => void (broken = type),
        /** What the page put on the clipboard. */
        copied,
        /** A paste at the focus, of a plain text: what the page leaves to the browser goes into the field. */
        paste(text) {
            const at = document.activeElement;
            if (!at.fire("paste", { clipboardData: { getData: () => text } }).defaultPrevented) {
                at.insert(text.replace(/[\r\n]/g, ""));
            }
        },
        get state() {
            return kept;
        },
        /** The mouse, with its button down since `press`, is this far from there. */
        moveTo(x, y, init = {}) {
            at = { clientX: x, clientY: y };
            (pressed ?? document.body).fire("pointermove", { buttons: 1, ...at, ...init });
        },
        /** VS Code gives the page the keyboard. */
        takeFocus() {
            focused = true;
            window.fire("focus", { bubbles: false });
        },
        /** The editor gets another width. */
        resize(width) {
            window.innerWidth = width;
            window.fire("resize");
        },
        /** An element the page watches has another size. */
        resized(element) {
            watched.filter(one => one.element === element).forEach(one => one.changed());
        },
        /** The editor tells the page something. */
        send: data => window.fire("message", { data }),
        click(element, init) {
            press(element, init);
            release(init);
        },
        /** The window loses the keyboard: the field the user is in hears it, and keeps its focus. */
        leaveWindow() {
            document.activeElement.fire("blur", { bubbles: false });
            document.activeElement.fire("focusout");
        },
        /** A move in a field's color picker, which is open. */
        pick(field, color) {
            field.value = color;
            field.fire("input");
        },
        /** What the user types at the focus. */
        type(text) {
            document.activeElement.insert?.(text);
        },
        /** Presses a key; the event says whether the page kept it from VS Code. */
        key(key, init) {
            const at = document.activeElement;
            const event = at.fire("keydown", { key, ...init });
            if (event.defaultPrevented) {
                return event;
            }
            if (key === "Enter") {
                at.commit?.();
            }
            // a modal dialog is asked to close wherever the keyboard is, and Chromium lets a page refuse that only once in a row.
            const dialog = key === "Escape" ? one("dialog[open]") : null;
            if (dialog) {
                if (!dialog.fire("cancel", { bubbles: false }).defaultPrevented || dialog.refused) {
                    dialog.close();
                }
                dialog.refused = true;
            }
            return event;
        },
        keyUp: () => document.activeElement.fire("keyup"),
        /** Goes to a field of the list and types over what it has. */
        fill(name, text) {
            const field = one(`.property[data-name="${name}"]`).querySelector("input");
            press(field);
            release();
            field.select();
            field.insert(text);
        },
        box: key => one(`.box[data-key="${key}"]`),
        row: name => one(`.property[data-name="${name}"]`),
        field: name => one(`.property[data-name="${name}"]`)?.querySelector("input, select") ?? null,
    };
}
