// The version of the designer that the page was made for, as the platform hears it: node --test test/
import assert from "node:assert/strict";
import * as fs from "node:fs";
import { test } from "node:test";
import { openDesigner } from "./support/designer.mjs";
import { answer } from "./standin/platform.mjs";

test("the requests for the picture, the toolbox and the slots say that the designer knows the panels without a name", async () => {
    const text = fs.readFileSync(new URL("standin/Panels.xaml", import.meta.url), "utf8").replaceAll("\r\n", "\n");
    const { asked, page, settle } = await openDesigner([], { version: 5, text, answer });
    page.one(".canvas").getBoundingClientRect = () => ({ left: 0, top: 0, right: 640, bottom: 632 });
    page.press(page.box("cmdFree"), { clientX: 16, clientY: 152 });
    page.moveTo(190, 60);
    await settle();
    for (const method of ["show", "toolbox", "drop"]) {
        const versions = asked.filter(request => request.method === method).map(({ designerVersion }) => designerVersion);
        assert.ok(versions.length > 0 && versions.every(version => version === 5), `${method}: ${versions}`);
    }
});
