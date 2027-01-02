// Bundles the extension into dist/extension.js, and the launch and settings code alone into out/ for the smoke script and the tests.
import * as esbuild from "esbuild";

const production = process.argv.includes("--production");
const watch = process.argv.includes("--watch");

const common = {
    bundle: true,
    format: "cjs",
    platform: "node",
    target: "node20",
    sourcemap: !production,
    minify: production,
    logLevel: "info",
};

const contexts = await Promise.all([
    esbuild.context({ ...common, entryPoints: ["src/extension.ts"], outfile: "dist/extension.js", external: ["vscode"] }),
    // the form designer's page, which runs in the browser VS Code shows it in.
    esbuild.context({ ...common, format: "iife", platform: "browser", target: "chrome138", entryPoints: { designer: "src/page/main.ts" }, outdir: "dist" }),
    esbuild.context({ ...common, entryPoints: ["src/launch.ts"], outfile: "out/launch.js" }),
    esbuild.context({ ...common, entryPoints: ["src/settings.ts"], outfile: "out/settings.js" }),
    esbuild.context({ ...common, entryPoints: ["src/edits.ts"], outfile: "out/edits.js" }),
    esbuild.context({ ...common, entryPoints: ["src/questions.ts"], outfile: "out/questions.js" }),
    esbuild.context({ ...common, entryPoints: ["src/designer.ts"], outfile: "out/designer.js" }),
    esbuild.context({ ...common, entryPoints: ["src/designerFlows.ts"], outfile: "out/designerFlows.js" }),
    esbuild.context({ ...common, entryPoints: ["src/designerItems.ts"], outfile: "out/designerItems.js" }),
    esbuild.context({ ...common, entryPoints: ["src/designerPictures.ts"], outfile: "out/designerPictures.js" }),
    esbuild.context({ ...common, entryPoints: ["src/page/layout.ts"], outfile: "out/layout.js" }),
    esbuild.context({ ...common, entryPoints: ["src/page/drops.ts"], outfile: "out/drops.js" }),
    esbuild.context({ ...common, entryPoints: ["src/page/listbox.ts"], outfile: "out/listbox.js" }),
    esbuild.context({ ...common, entryPoints: ["src/page/panels.ts"], outfile: "out/panels.js" }),
]);

if (watch) {
    await Promise.all(contexts.map(context => context.watch()));
} else {
    await Promise.all(contexts.map(context => context.rebuild()));
    await Promise.all(contexts.map(context => context.dispose()));
}
