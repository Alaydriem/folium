import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline";
import { Groups } from "./Groups.mjs";
import { Owned } from "./Owned.mjs";
import { Paths } from "./Paths.mjs";
import { Ports } from "./Ports.mjs";

// Runs each group as a process of its own, with its own Folium, folders and port.
export class ParallelRun {
    static FIRST_PORT = 9341;

    // About three times the longest group, which took from 115 to 157 s in the measured runs.
    // A group that runs longer hangs.
    static LIMIT = 450_000;

    constructor(script, limit = ParallelRun.LIMIT) {
        this.script = script;
        this.limit = limit;
        // The process of each group that was started.
        this.groups = new Map();
        this.lines = [];
        this.failed = [];
        this.total = 0;
        this.passed = 0;
        this.shots = path.resolve(process.env.FOLIUM_E2E_SHOTS ?? path.join(Paths.work, "shots"));
    }

    say(line) {
        this.lines.push(line);
        console.log(line);
    }

    // A run that is stopped takes the processes of its groups with it, and no other.
    watch() {
        const stop = () => {
            for (const child of this.groups.values()) {
                // One that has ended has no id of its own any more.
                if (child.exitCode === null && child.signalCode === null) child.kill();
            }
            for (const [name, child] of this.groups) this.end(name, child);
            process.exit(1);
        };
        for (const signal of ["SIGINT", "SIGTERM", "SIGBREAK", "SIGHUP"]) {
            process.on(signal, stop);
        }
    }

    // What a group left. Its process has ended: what it held is closed, and Windows ends the
    // direct children of a node process with it.
    end(name, child) {
        try {
            const owned = new Owned(path.join(Paths.work, name));
            owned.ended(child.pid);
            const ended = owned.end();
            for (const pid of ended) this.say(`[${name}] ended a process that was left: ${pid}`);
        } catch (error) {
            this.say(`[${name}] ${error.message.split("\n")[0]}`);
        }
    }

    // The exit code of the group, or null when it ran over the limit and was ended.
    async wait(child) {
        let late = false;
        const timer = setTimeout(() => {
            late = true;
            // By the handle of the process, so that no list of ids decides what ends.
            child.kill();
        }, this.limit);
        const closed = new Promise((done) => child.once("close", done));
        const code = await new Promise((done) => child.once("exit", done));
        clearTimeout(timer);
        // A process that was left can hold the output of the group open for ever.
        const drain = setTimeout(() => {
            child.stdout.destroy();
            child.stderr.destroy();
        }, 5000);
        await closed;
        clearTimeout(drain);
        return late ? null : code;
    }

    async group(name, port) {
        const flows = Groups.of(name);
        const said = new Set();
        const started = Date.now();
        // Before the group starts, so that no record of an earlier run is ever acted on.
        new Owned(path.join(Paths.work, name)).clear();
        const child = spawn(process.execPath, [this.script], {
            stdio: ["ignore", "pipe", "pipe"],
            env: {
                ...process.env,
                FOLIUM_E2E_GROUP: name,
                FOLIUM_TEST_INSTANCE: name,
                FOLIUM_E2E_PORT: String(port),
                FOLIUM_E2E_WORK: path.join(Paths.work, name),
                FOLIUM_E2E_SHOTS: path.join(this.shots, name),
            },
        });
        this.groups.set(name, child);
        for (const stream of [child.stdout, child.stderr]) {
            createInterface({ input: stream }).on("line", (line) => {
                const flow = flows.find((one) => line.startsWith(`PASS  ${one.name} (`));
                const wrong = flows.find((one) => line.startsWith(`FAIL  ${one.name} (`));
                if (flow) {
                    said.add(flow.name);
                    this.passed++;
                }
                if (wrong) {
                    said.add(wrong.name);
                    this.failed.push(`[${name}] ${line}`);
                }
                if (!/^\d+ of \d+ flows passed$/.test(line)) this.say(`[${name}] ${line}`);
            });
        }
        const code = await this.wait(child);
        this.end(name, child);
        this.total += flows.length;
        const lost = flows.filter((flow) => !said.has(flow.name));
        const why =
            code === null
                ? `the group ran over ${this.limit / 1000} s and was ended`
                : "the group ended before it";
        for (const flow of lost) this.failed.push(`[${name}] FAIL  ${flow.name}: ${why}`);
        if (code !== 0 && !lost.length && !this.failed.some((l) => l.startsWith(`[${name}]`))) {
            this.failed.push(`[${name}] FAIL  the group ended with ${code}`);
        }
        this.say(`[${name}] ended after ${((Date.now() - started) / 1000).toFixed(1)} s`);
    }

    async run(build) {
        Groups.check();
        this.watch();
        fs.mkdirSync(this.shots, { recursive: true });
        this.say(`build: ${build.toFixed(1)} s`);
        const started = Date.now();
        const side = Groups.names(Groups.SIDE_BY_SIDE);
        const ports = [];
        for (let at = 0; at < side.length; at++) {
            ports.push(await Ports.take(ParallelRun.FIRST_PORT + at));
        }
        await Groups.sideBySide(side, (name, at) => this.group(name, ports[at]));
        for (const name of Groups.names(Groups.ALONE)) {
            await this.group(name, await Ports.take(ParallelRun.FIRST_PORT));
        }
        this.say(`${this.passed} of ${this.total} flows passed`);
        for (const line of this.failed) this.say(line);
        this.say(`flows: ${((Date.now() - started) / 1000).toFixed(1)} s`);
        fs.writeFileSync(path.join(this.shots, "e2e.txt"), `${this.lines.join("\n")}\n`);
        return this.failed.length;
    }
}
