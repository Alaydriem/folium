import { Held } from "./Held.mjs";
import { Paths } from "./Paths.mjs";

// The process that a process of this run started to take its place. It is found by its parent, and
// known from then on by its id, its program and its start time together. It stands where a child
// process stands.
export class Successor {
    constructor(pid, program, created) {
        this.pid = pid;
        this.program = program;
        this.created = created;
        this.gone = false;
    }

    claims() {
        // Its own start time, to the millisecond that two readings of it can differ by.
        return [{ pid: this.pid, from: this.created - 5, to: this.created + 5, until: null }];
    }

    get exitCode() {
        if (!this.gone) this.gone = !this.runs();
        return this.gone ? 0 : null;
    }

    runs() {
        try {
            process.kill(this.pid, 0);
        } catch {
            return false;
        }
        // Something has the id. It counts only when it is still the same process.
        return Held.find([this.program], this.claims()).length > 0;
    }

    kill() {
        if (!this.gone) Held.end([this.program], this.claims());
    }

    once(_, done) {
        const look = () => (this.exitCode === null ? setTimeout(look, 100) : done());
        look();
    }

    // Waits for `before` to end, then gives the process that it started. `from` is a time before
    // `before` was created.
    static async of(before, from) {
        for (let tries = 0; tries < 60; tries++) {
            const claim = { pid: before.pid, from, to: null, until: Date.now() };
            const next = Held.find([Paths.exe], [claim]).find((one) => one.parent === before.pid);
            if (next && before.exitCode !== null) {
                return new Successor(next.pid, next.program, next.created);
            }
            await new Promise((done) => setTimeout(done, 250));
        }
        throw new Error("the app did not start again");
    }
}
