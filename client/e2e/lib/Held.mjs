import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The only way in which the run ends a process that it holds no handle of. See held.ps1.
export class Held {
    static SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "held.ps1");

    static find(programs, claims) {
        return Held.ask("find", programs, claims);
    }

    // Gives the processes that were ended.
    static end(programs, claims) {
        return Held.ask("end", programs, claims);
    }

    static ask(act, programs, claims) {
        const args = ["-NoProfile", "-File", Held.SCRIPT, "-Act", act];
        const input = JSON.stringify({
            programs: programs.map((program) => path.resolve(program)),
            claims,
        });
        const done = spawnSync("pwsh", args, { input, encoding: "utf8", timeout: 30000 });
        if (done.status !== 0) throw new Error(`no look at the processes: ${done.stderr}`);
        return done.stdout
            .split(/\r?\n/)
            .filter(Boolean)
            .map((line) => {
                const [pid, parent, created, ...program] = line.split("|");
                return {
                    pid: Number(pid),
                    parent: Number(parent),
                    created: Number(created),
                    program: program.join("|"),
                };
            });
    }
}
