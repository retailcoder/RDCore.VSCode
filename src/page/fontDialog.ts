// The dialog of a font: its name, size and styles, and a sample of them. What it gives goes to the platform as it is.
import { type FormFont, type PageStrings, fontToSet } from "../designer";
import { el, format } from "./dom";

const Styles = ["isBold", "isItalic", "isUnderline", "isStrikethrough"] as const;

/** Asks for the font of a property, beginning with the one it has, or with none when the controls differ. Nothing when the dialog is given up. */
export function askFont(strings: PageStrings, property: string, font: FormFont | null): Promise<FormFont | undefined> {
    const name = el("input", { type: "text", required: true, spellcheck: "false", autofocus: true });
    const size = el("input", { type: "number", required: true, step: "any" });
    name.value = font?.name ?? "";
    size.value = font ? String(font.size) : "";
    const boxes = Styles.map(style => {
        const box = el("input", { type: "checkbox" });
        box.checked = font?.[style] ?? false;
        return box;
    });
    const [bold, italic, underline, strikethrough] = boxes;
    const labels = [strings.bold, strings.italic, strings.underline, strings.strikethrough];
    const sample = el("div", { class: "sample", "aria-label": strings.sample }, "AaBbYyZz 123");
    const cancel = el("button", { type: "button" }, strings.cancel);
    const title = format(strings.fontOf, property);
    const dialog = el("dialog", { class: "font", "aria-label": title },
        el("form", { method: "dialog" },
            el("h2", {}, title),
            el("label", { class: "row" }, el("span", {}, strings.fontName), name),
            el("label", { class: "row" }, el("span", {}, strings.fontSize), size),
            ...boxes.map((box, index) => el("label", {}, box, labels[index])),
            sample,
            el("div", { class: "buttons" }, el("button", { type: "submit", value: "ok" }, strings.ok), cancel)));
    const draw = () => {
        const { style } = sample;
        style.fontFamily = JSON.stringify(name.value);
        style.fontSize = size.value ? `${size.value}pt` : "";
        style.fontWeight = bold.checked ? "bold" : "normal";
        style.fontStyle = italic.checked ? "italic" : "normal";
        style.textDecoration = [underline.checked ? "underline" : "", strikethrough.checked ? "line-through" : ""].join(" ").trim();
    };
    dialog.addEventListener("input", draw);
    cancel.addEventListener("click", () => dialog.close());
    // the keys of the dialog are its own: none moves a control behind it.
    dialog.addEventListener("keydown", event => event.stopPropagation());
    draw();
    document.body.append(dialog);
    return new Promise(resolve => {
        dialog.addEventListener("close", () => {
            dialog.remove();
            resolve(dialog.returnValue !== "ok" ? undefined : fontToSet(font, {
                name: name.value, size: size.valueAsNumber,
                isBold: bold.checked, isItalic: italic.checked, isUnderline: underline.checked, isStrikethrough: strikethrough.checked,
            }));
        });
        dialog.showModal();
    });
}
