import fs from "node:fs";
import path from "node:path";

// The note files of a repo and what each holds, to show that Folium changed none of them.
export class NoteFiles {
    static read(root) {
        const notes = new Map();
        for (const name of fs.readdirSync(root, { recursive: true })) {
            const relative = name.replaceAll("\\", "/");
            // Folders with a dot hold what Folium and git keep, and the deleted files.
            if (!relative.endsWith(".md") || relative.split("/").some((p) => p.startsWith("."))) {
                continue;
            }
            notes.set(relative, fs.readFileSync(path.join(root, name)).toString("base64"));
        }
        return notes;
    }

    // The names of the notes that are not the same in both.
    static changed(before, after) {
        const names = new Set([...before.keys(), ...after.keys()]);
        return [...names].filter((name) => before.get(name) !== after.get(name)).sort();
    }
}
