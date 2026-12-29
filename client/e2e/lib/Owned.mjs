import fs from "node:fs";
import path from "node:path";
import { Held } from "./Held.mjs";
import { Paths } from "./Paths.mjs";

// The processes of one group of one run. An app that restarted itself is no child of anything that
// still runs, so it is found by the recorded id of the process that started it.
export class Owned {
    // A clock of Windows and one of node can differ by this much.
    static SLACK = 2000;

    constructor(work = Paths.work) {
        this.file = path.join(work, "owned.jsonl");
        // Only a program of the test build is ever ended: the one of this checkout, and the copy
        // under a later name that one flow makes in the folders of its run.
        this.programs = [Paths.exe, path.join(work, "run", "Folium-8.exe")];
    }

    // Forgets the run before this one: its processes are not of this run.
    clear() {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.writeFileSync(this.file, "");
    }

    write(entry) {
        fs.mkdirSync(path.dirname(this.file), { recursive: true });
        fs.appendFileSync(this.file, `${JSON.stringify(entry)}\n`);
    }

    // A process of this run that was created between `from` and `to`. `held`: the process of the
    // group holds its handle, so Windows gives its id to no other while the group lives. `owner`:
    // it is the process of the group.
    record(pid, from, { to = Date.now(), held = false, owner = false } = {}) {
        this.write({ pid, from, to, held, owner });
    }

    // The process with this id had ended at this time.
    ended(pid, at = Date.now()) {
        this.write({ pid, ended: at });
    }

    records() {
        if (!fs.existsSync(this.file)) return [];
        const records = [];
        for (const line of fs.readFileSync(this.file, "utf8").split("\n").filter(Boolean)) {
            const entry = JSON.parse(line);
            if (entry.ended === undefined) records.push(entry);
            else {
                const last = records.findLast((record) => record.pid === entry.pid);
                if (last) last.ended ??= entry.ended;
            }
        }
        return records;
    }

    // What held.ps1 is asked for. A child counts only up to the time at which its parent is known
    // to have lived: its end, or for a held one the end of the group. With neither, a parent has
    // children only while it can be seen to run.
    claims(now = Date.now()) {
        const records = this.records();
        const owner = records.find((record) => record.owner);
        const group = owner?.ended ?? now;
        return records.map((record) => ({
            pid: record.pid,
            from: record.from - Owned.SLACK,
            to: record.to + Owned.SLACK,
            until: record.ended ?? (record.owner ? now : record.held ? group : null),
        }));
    }

    // Ends them, and gives their ids. A run with no record ends nothing.
    end() {
        const claims = this.claims();
        if (!claims.length) return [];
        return Held.end(this.programs, claims).map((one) => one.pid);
    }
}
