// The file the user chooses as a picture, and its path in the project: a file from elsewhere is copied there first. The platform says where pictures go and
// has the last word on a path. No VS Code API here, so the tests run the very same code.

/** An address of a file or a folder, as VS Code has one; its path has "/" between its names, on every system. */
export interface Address {
    readonly scheme: string;
    readonly authority: string;
    readonly path: string;
}

/** What placing a picture takes of the editor's file system. */
export interface PictureHost<U extends Address> {
    /** Whether the file system takes two names that differ only in letter case for one. */
    readonly ignoresCase: boolean;
    join(folder: U, name: string): U;
    /** What a folder has, which is made when it isn't there. A link isn't a file, whatever it leads to. */
    list(folder: U): Promise<readonly { readonly name: string; readonly isFile: boolean }[]>;
    read(file: U): PromiseLike<Uint8Array>;
    write(file: U, content: Uint8Array): PromiseLike<void>;
    /** Copies a file to a name that has nothing; false when the file system has something of that name, which is left as it is. */
    copyNew(source: U, target: U): PromiseLike<boolean>;
    remove(file: U): PromiseLike<void>;
}

/** Where a picture is in the project, and the copy that was made for it, if one was. */
export interface PlacedPicture<U> {
    readonly path: string;
    readonly copy?: U;
}

// names that one file system or another takes for the same: a Mac may write an accent apart from its letter.
const fold = (name: string): string => name.normalize("NFC").toLowerCase();

/** The path of a file from a folder, with "/" between its names, or nothing when it isn't under it. */
export function pathIn(folder: Address, file: Address, ignoresCase: boolean): string | undefined {
    const same = (a: string, b: string) => a === b || (ignoresCase && fold(a) === fold(b));
    const [above, names] = [folder, file].map(({ path }) => path.split("/").filter(Boolean));
    return folder.scheme === file.scheme && fold(folder.authority) === fold(file.authority) && above.every((name, at) => at < names.length && same(name, names[at]))
        ? names.slice(above.length).join("/") : undefined;
}

/** The name of a chosen file's copy: its own, in any folder and on any system, with a number from the second try on. */
export function copyName(path: string, attempt: number): string {
    const name = path.split(/[\\/]/).at(-1)!.replace(/[:*?"<>|\u0000-\u001f]/g, "-");
    return attempt === 1 ? name : name.replace(/^(.+?)(\.[^.]*)?$/, `$1-${attempt}$2`);
}

let lastPlaced: Promise<unknown> = Promise.resolve();

/**
 * The path that names a chosen file in the project. A file from outside it is copied under a name that no file of the folder has, unless the folder has the
 * very same one under its name. One picture is placed at a time: VS Code looks whether a name is free and copies to it in two steps.
 */
export function placePicture<U extends Address>(host: PictureHost<U>, project: U, copyFolder: U, chosen: U): Promise<PlacedPicture<U>> {
    const placed = lastPlaced.then(() => place(host, project, copyFolder, chosen));
    lastPlaced = placed.catch(() => {});
    return placed;
}

async function place<U extends Address>(host: PictureHost<U>, project: U, copyFolder: U, chosen: U): Promise<PlacedPicture<U>> {
    const own = pathIn(project, chosen, host.ignoresCase);
    if (own !== undefined) {
        return { path: own };
    }
    const into = pathIn(project, copyFolder, host.ignoresCase);
    if (into === undefined) {
        throw new Error(copyFolder.path);
    }

    const content = await host.read(chosen);
    const there = await host.list(copyFolder);
    const pathOf = (name: string) => (into ? `${into}/${name}` : name);
    // the bytes compared are written here, and copied from here: the chosen file may change, or be a link, which a copy of it would be too.
    let staged: U | undefined;
    try {
        for (let attempt = 1; ; attempt++) {
            const name = copyName(chosen.path, attempt);
            const taken = there.filter(other => fold(other.name) === fold(name));
            if (taken.length === 0) {
                if (!staged) {
                    staged = host.join(copyFolder, `.picture-${crypto.randomUUID()}.tmp`);
                    await host.write(staged, content);
                }
                // the file system has the last word: a short name, for one, is in no listing.
                const copy = host.join(copyFolder, name);
                if (await host.copyNew(staged, copy)) {
                    return { path: pathOf(name), copy };
                }
            }
            for (const other of taken) {
                if (other.isFile && Buffer.compare(content, await host.read(host.join(copyFolder, other.name))) === 0) {
                    return { path: pathOf(other.name) };
                }
            }
        }
    } finally {
        if (staged) {
            await Promise.resolve(host.remove(staged)).catch(() => {});
        }
    }
}
