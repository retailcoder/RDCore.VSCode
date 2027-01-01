// Put before the designer's page by open.mjs: tells what the mouse does to the log (log.ts), and what the page shows once it is done.
(() => {
    const acquire = window.acquireVsCodeApi;
    let editor;
    window.acquireVsCodeApi = () => (editor ??= acquire());
    const say = line => editor?.postMessage({ type: "mouse", line });
    const on = target => (target?.closest?.(".handle") ? "a handle" : target?.closest?.(".tool") ? "a tool" : target?.closest?.(".box") ? "a control" : target?.closest?.(".surface") ? "the form" : "elsewhere");
    const at = event => `${event.pointerType ?? ""} ${event.pointerId ?? ""} at ${Math.round(event.clientX)},${Math.round(event.clientY)} button ${event.button} buttons ${event.buttons}${event.isTrusted ? "" : " not trusted"}`;
    let [moves, buttons, last] = [0, 0, 0];
    window.addEventListener("pointermove", event => {
        moves++;
        // one line for many moves, and one as soon as the buttons are others.
        if (event.buttons !== buttons || (event.buttons && Date.now() - last > 250)) {
            say(`moved ${moves} times, ${at(event)}`);
            [moves, buttons, last] = [0, event.buttons, Date.now()];
        }
    }, { capture: true });
    for (const type of ["pointerdown", "pointerup", "pointercancel", "gotpointercapture", "lostpointercapture", "dragstart", "contextmenu"]) {
        window.addEventListener(type, event => {
            say(`${type} on ${on(event.target)}, ${at(event)}`);
            buttons = event.buttons;
        }, { capture: true });
    }
    window.addEventListener("pointerup", () => setTimeout(() => {
        const count = selector => [...document.querySelectorAll(selector)].filter(element => !element.hidden).length;
        say(`2 s after the release: ${count(".carried")} carried, ${document.querySelector(".drops")?.hidden ? "no outline" : "outlines"}, ${count(".room")} panels making room`);
    }, 2000), { capture: true });
    for (const type of ["focus", "blur", "resize"]) {
        window.addEventListener(type, event => event.target === window && say(`${type}: ${window.innerWidth} x ${window.innerHeight}, scale ${window.devicePixelRatio}`));
    }
    window.addEventListener("keydown", event => event.key === "Escape" && say("Escape"), { capture: true });
    window.addEventListener("error", ({ message }) => say(`an error in the page: ${message}`));
})();
