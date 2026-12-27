import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Paths } from "./Paths.mjs";

// The release build of the e2e identifier. It runs only when a source is newer than the program.
export class Build {
    static SOURCES = [
        "client/src",
        "client/static",
        "client/src-tauri/src",
        "client/src-tauri/capabilities",
        "client/src-tauri/permissions",
        "client/src-tauri/tauri.conf.json",
        "client/src-tauri/Cargo.toml",
        "client/package.json",
        "client/e2e/tauri.e2e.conf.json",
        "common/src",
        "Cargo.lock",
    ];

    newest(entry) {
        const stat = fs.statSync(entry, { throwIfNoEntry: false });
        if (!stat) return 0;
        if (!stat.isDirectory()) return stat.mtimeMs;
        // The bindings and their barrel are written again by each build.
        if (path.basename(entry) === "bindings") return 0;
        return Math.max(0, ...fs.readdirSync(entry).map((n) => this.newest(path.join(entry, n))));
    }

    stale() {
        const built = fs.statSync(Paths.exe, { throwIfNoEntry: false });
        if (!built) return true;
        return Build.SOURCES.some((s) => this.newest(path.join(Paths.root, s)) > built.mtimeMs);
    }

    run(command, args, log) {
        const out = fs.openSync(log, "a");
        const done = spawnSync(command, args, {
            cwd: Paths.client,
            shell: true,
            stdio: ["ignore", out, out],
            env: { ...process.env, CARGO_BUILD_JOBS: "8" },
        });
        fs.closeSync(out);
        if (done.status !== 0) throw new Error(`${command} ${args[0]} failed, see ${log}`);
    }

    ensure() {
        if (!this.stale()) return false;
        fs.mkdirSync(Paths.work, { recursive: true });
        const log = path.join(Paths.work, "build.log");
        fs.writeFileSync(log, "");
        const started = new Date();
        if (!fs.existsSync(path.join(Paths.client, "src/js/bindings/index.ts"))) {
            this.run("mise", ["run", "bindings"], log);
        }
        this.run(
            "yarn",
            ["tauri", "build", "--no-sign", "--no-bundle", "--config", "e2e/tauri.e2e.conf.json"],
            log,
        );
        fs.copyFileSync(path.join(Paths.release, "folium.exe"), Paths.exe);
        // A source that changed while the build ran makes the next run build again.
        fs.utimesSync(Paths.exe, started, started);
        return true;
    }
}
