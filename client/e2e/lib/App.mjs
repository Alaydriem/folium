import { spawn } from "node:child_process";
import fs from "node:fs";
import { chromium } from "playwright-core";
import { Paths } from "./Paths.mjs";
import { Successor } from "./Successor.mjs";

// The built app as one process of this run, with its page over CDP.
export class App {
    constructor() {
        this.child = null;
        this.browser = null;
        this.page = null;
        this.errors = [];
    }

    async answers() {
        const address = `http://127.0.0.1:${Paths.PORT}/json/version`;
        return fetch(address).then(
            () => true,
            () => false,
        );
    }

    async start() {
        // The webview of the app before this one can keep the port for a moment.
        for (let tries = 0; await this.answers(); tries++) {
            if (tries === 50) throw new Error(`port ${Paths.PORT} is in use`);
            await new Promise((done) => setTimeout(done, 200));
        }
        this.startedAt = Date.now();
        this.child = spawn(Paths.exe, [], {
            stdio: "ignore",
            env: {
                ...process.env,
                WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${Paths.PORT}`,
            },
        });
        this.record();
        return this.connect();
    }

    // Takes the process that the app of this object started to take its place, on the same port.
    async follow() {
        const next = await Successor.of(this.child);
        await this.browser?.close().catch(() => {});
        this.browser = null;
        this.child = next;
        this.record();
        return this.connect();
    }

    record() {
        if (process.env.FOLIUM_E2E_PIDS) {
            fs.appendFileSync(
                process.env.FOLIUM_E2E_PIDS,
                `${this.child.pid} task-19 folium-e2e.exe\n`,
            );
        }
    }

    async connect() {
        for (let tries = 0; tries < 200 && !this.browser; tries++) {
            if (this.child.exitCode !== null) throw new Error("the app ended at its start");
            this.browser = await chromium
                .connectOverCDP(`http://127.0.0.1:${Paths.PORT}`)
                .catch(() => null);
            if (!this.browser) await new Promise((done) => setTimeout(done, 100));
        }
        if (!this.browser) throw new Error("no debugging port");
        const context = this.browser.contexts()[0];
        this.page = context.pages()[0] ?? (await context.waitForEvent("page"));
        this.page.on("console", (message) => {
            if (message.type() !== "error") return;
            const from = message.location().url;
            this.errors.push(`${message.text().slice(0, 200)} (${from})`);
        });
        this.page.on("pageerror", (error) =>
            this.errors.push(
                String(error.stack ?? error)
                    .replaceAll("\n", " ")
                    .slice(0, 300),
            ),
        );
        await this.page.waitForFunction(() => window.__TAURI_INTERNALS__?.invoke);
        return this.page;
    }

    invoke(command, args = {}) {
        return this.page.evaluate(
            ([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a),
            [command, args],
        );
    }

    // Stops the process that this object started, and no other.
    async stop() {
        await this.browser?.close().catch(() => {});
        this.browser = null;
        const child = this.child;
        if (!child || child.exitCode !== null) return;
        const ended = new Promise((done) => child.once("exit", done));
        child.kill();
        await ended;
        this.child = null;
    }
}
