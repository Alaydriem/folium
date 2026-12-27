import { spawnSync } from "node:child_process";
import path from "node:path";
import { Paths } from "./Paths.mjs";

// The process that a process of this run started to take its place. It is found by its parent, so
// no other process is ever taken. It stands where a child process stands.
export class Successor {
    constructor(pid) {
        this.pid = pid;
    }

    get exitCode() {
        try {
            process.kill(this.pid, 0);
            return null;
        } catch {
            return 0;
        }
    }

    kill() {
        if (this.exitCode === null) process.kill(this.pid);
    }

    once(_, done) {
        const look = () => (this.exitCode === null ? setTimeout(look, 100) : done());
        look();
    }

    // Waits for `before` to end, then gives the process that it started.
    static async of(before) {
        const query =
            `Get-CimInstance Win32_Process -Filter "ParentProcessId = ${before.pid} AND ` +
            `Name = '${path.basename(Paths.exe)}'" | ForEach-Object { $_.ProcessId }`;
        for (let tries = 0; tries < 60; tries++) {
            const found = spawnSync("pwsh", ["-NoProfile", "-Command", query], {
                encoding: "utf8",
            });
            const pid = Number(found.stdout.trim().split(/\s+/)[0]);
            if (pid && before.exitCode !== null) return new Successor(pid);
            await new Promise((done) => setTimeout(done, 250));
        }
        throw new Error("the app did not start again");
    }
}
