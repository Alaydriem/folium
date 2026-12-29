import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// A run on a desktop of its own, so that no window of a test takes the keyboard of the person.
export class Quiet {
    static SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), "quiet.ps1");

    static get on() {
        return process.env.FOLIUM_E2E_QUIET === "1";
    }

    // Runs this program again on that desktop, and gives its exit code.
    static run(args) {
        const done = spawnSync(
            "pwsh",
            ["-NoProfile", "-File", Quiet.SCRIPT, process.execPath, ...args],
            { stdio: "inherit", env: { ...process.env, FOLIUM_E2E_QUIET: "1" } },
        );
        return done.status ?? 1;
    }
}
