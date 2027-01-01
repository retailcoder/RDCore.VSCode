// The stand-in's picture of a form: boxes and small letters in a PNG file, with nothing but Node.
import { crc32, deflateSync } from "node:zlib";

// the characters from space to ~, each as five columns of seven dots, the top one in the lowest bit.
const Font = Buffer.from(`0000000000 00005f0000 0007000700 147f147f14 242a7f2a12 2313086462 3649552250 0005030000 001c224100 0041221c00 14083e0814 08083e0808 0050300000 0808080808
0060600000 2010080402 3e5149453e 00427f4000 4261514946 2141454b31 1814127f10 2745454539 3c4a494930 0171090503 3649494936 064949291e 0036360000 0056360000
0814224100 1414141414 0041221408 0201510906 324979413e 7e1111117e 7f49494936 3e41414122 7f4141221c 7f49494941 7f09090901 3e4149497a 7f0808087f 00417f4100
2040413f01 7f08142241 7f40404040 7f020c027f 7f0408107f 3e4141413e 7f09090906 3e4151215e 7f09192946 4649494931 01017f0101 3f4040403f 1f2040201f 3f4038403f
6314081463 0708700807 6151494543 007f414100 0204081020 0041417f00 0402010204 4040404040 0001020400 2054545478 7f48444438 3844444420 384444487f 3854545418
087e090102 0c5252523e 7f08040478 00447d4000 2040443d00 7f10284400 00417f4000 7c04180478 7c08040478 3844444438 7c14141408 081414187c 7c08040408 4854545420
043f444020 3c4040207c 1c2040201c 3c4030403c 4428102844 0c5050503c 4464544c44 0008364100 00007f0000 0041360800 1008081008`.replace(/\s/g, ""), "hex");

function chunk(type, data) {
    const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, check]);
}

/** The picture of a form; or, of a container of it, the part that shows its controls, without them. */
export function picture(form, places, scale, container) {
    const bounds = places.get(form).bounds;
    const [width, height] = [Math.round(bounds.width * scale), Math.round(bounds.height * scale)];
    const row = width * 3 + 1;
    const dots = Buffer.alloc(row * height);
    const at = value => Math.round(value * scale);

    // a box in the picture's own pixels, cut off at a clip.
    const fill = (left, top, right, bottom, color, clip) => {
        const [x0, x1] = [Math.max(left, at(clip.left), 0), Math.min(right, at(clip.left + clip.width), width)];
        for (let y = Math.max(top, at(clip.top), 0); y < Math.min(bottom, at(clip.top + clip.height), height); y++) {
            for (let x = x0; x < x1; x++) {
                dots.writeUIntBE(color, y * row + 1 + x * 3, 3);
            }
        }
    };
    const box = ({ left, top, width, height }, color, clip) => fill(at(left), at(top), at(left + width), at(top + height), color, clip);
    const frame = ({ left, top, width, height }, color, clip) => {
        const [x0, y0, x1, y1] = [at(left), at(top), at(left + width), at(top + height)];
        const line = Math.max(1, Math.floor(scale));
        fill(x0, y0, x1, y0 + line, color, clip);
        fill(x0, y1 - line, x1, y1, color, clip);
        fill(x0, y0, x0 + line, y1, color, clip);
        fill(x1 - line, y0, x1, y1, color, clip);
    };
    const letter = Math.max(1, Math.round(scale));
    const widthOf = text => text.length * 6 * letter / scale;
    const write = (text, left, top, clip) => {
        for (const [index, character] of [...text].entries()) {
            const from = (character.charCodeAt(0) - 32) * 5;
            for (let column = 0; column < 5; column++) {
                for (let dot = 0; dot < 7; dot++) {
                    if ((Font[from + column] ?? 0) >> dot & 1) {
                        const [x, y] = [at(left) + (index * 6 + column) * letter, at(top) + dot * letter];
                        fill(x, y, x + letter, y + letter, 0x202020, clip);
                    }
                }
            }
        }
    };

    const draw = (node, clip) => {
        const { bounds, client, cells } = places.get(node);
        const { Caption = "", Text = "" } = node.attributes;
        const { left, top, width, height } = bounds;
        const middle = top + (height - 7 * letter / scale) / 2;
        switch (node.cls) {
            case "Form":
                box(bounds, 0xf0f0f0, clip);
                break;
            case "Frame":
                frame({ left, top: top + 7, width, height: height - 7 }, 0xa0a0a0, clip);
                box({ left: left + 6, top, width: widthOf(Caption) + 4, height: 14 }, 0xf0f0f0, clip);
                write(Caption, left + 8, top + 3, clip);
                break;
            case "StackPanel":
            case "WrapPanel":
            case "DockPanel":
            case "GridPanel":
                frame(bounds, 0xc8c8c8, clip);
                cells.forEach(cell => frame(cell, 0xdcdcdc, client));
                break;
            case "CommandButton":
                box(bounds, 0xe1e1e1, clip);
                frame(bounds, 0xadadad, clip);
                write(Caption, left + (width - widthOf(Caption)) / 2, middle, clip);
                break;
            case "TextBox":
            case "ListBox":
                box(bounds, 0xffffff, clip);
                frame(bounds, 0x7a7a7a, clip);
                write(Text, left + 4, node.cls === "ListBox" ? top + 4 : middle, clip);
                break;
            case "CheckBox":
                box({ left, top: top + height / 2 - 6, width: 12, height: 12 }, 0xffffff, clip);
                frame({ left, top: top + height / 2 - 6, width: 12, height: 12 }, 0x333333, clip);
                write(Caption, left + 18, middle, clip);
                break;
            case "Line":
                box(bounds, 0x000000, clip);
                break;
            default:
                write(Caption, left, middle, clip);
        }
        if (node !== container) {
            node.children.filter(child => !container || holds(child, container)).forEach(child => draw(child, client));
        }
    };
    const holds = (node, inner) => node === inner || node.children.some(child => holds(child, inner));
    draw(form, bounds);
    return container ? file(...cropped(places.get(container).client)) : file(width, height, dots);

    function cropped({ left, top, width, height }) {
        const [x, y, across, down] = [at(left), at(top), at(left + width) - at(left), at(top + height) - at(top)];
        return [across, down, Buffer.concat(Array.from({ length: down }, (_, line) => {
            const from = (y + line) * row + 1 + x * 3;
            return Buffer.concat([Buffer.alloc(1), dots.subarray(from, from + across * 3)]);
        }))];
    }

    function file(width, height, dots) {

    const head = Buffer.alloc(13);
    head.writeUInt32BE(width, 0);
    head.writeUInt32BE(height, 4);
    head.set([8, 2, 0, 0, 0], 8);
    const png = Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(dots, { level: 1 })), chunk("IEND", Buffer.alloc(0))]);
    return { width, height, scale, png: png.toString("base64") };
    }
}
