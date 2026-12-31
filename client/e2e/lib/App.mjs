import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { Owned } from "./Owned.mjs";
import { Paths } from "./Paths.mjs";
import { Quiet } from "./Quiet.mjs";
import { Successor } from "./Successor.mjs";

// The built app as one process of this run, with its page over CDP.
export class App {
    static LOG_LINES = 15;
    // What the app says on its error output.
    static SAID = path.join(Paths.work, "said", `${Paths.IDENTIFIER}.txt`);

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

    async start(args = []) {
        // The webview of the app before this one can keep the port for a moment.
        for (let tries = 0; await this.answers(); tries++) {
            if (tries === 50) throw new Error(`port ${Paths.PORT} is in use`);
            await new Promise((done) => setTimeout(done, 200));
        }
        this.startedAt = Date.now();
        // A panic at the start is written only here, not in the log.
        fs.mkdirSync(path.dirname(App.SAID), { recursive: true });
        const said = fs.openSync(App.SAID, "w");
        this.child = spawn(Paths.exe, args, {
            stdio: ["ignore", "ignore", said],
            env: {
                ...process.env,
                // A window that another one covers still draws.
                WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
                    `--remote-debugging-port=${Paths.PORT} ` +
                    "--disable-backgrounding-occluded-windows",
            },
        });
        fs.closeSync(said);
        const child = this.child;
        this.record(this.startedAt, { held: true });
        child.once("exit", () => new Owned().ended(child.pid));
        return this.connect().catch(async (error) => {
            // The page can close some seconds before the process ends.
            for (let tries = 0; tries < 50 && child.exitCode === null; tries++) {
                await new Promise((done) => setTimeout(done, 100));
            }
            throw new Error(`${error.message.split("\n")[0]}, ${this.state()}`);
        });
    }

    // Why a start failed: the end of the process, and the last lines that the app wrote.
    state() {
        const { exitCode, signalCode } = this.child;
        const alive = exitCode === null && signalCode === null;
        const seconds = ((Date.now() - this.startedAt) / 1000).toFixed(1);
        const log = App.lines(path.join(Paths.local, "logs", "folium.log"));
        const said = App.lines(App.SAID);
        return [
            `after ${seconds} s, ${alive ? "it still runs" : `exit code ${exitCode ?? signalCode}`}`,
            ...(log.length ? log : ["no log"]),
            ...(said.length ? ["error output:", ...said] : ["no error output"]),
        ].join("\n");
    }

    static lines(file) {
        const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : "";
        return text ? text.split("\n").slice(-App.LOG_LINES) : [];
    }

    // Takes the process that the app of this object started to take its place, on the same port.
    async follow() {
        const before = this.child;
        const next = await Successor.of(before, before.created ?? this.startedAt - Owned.SLACK);
        // A child process records its own end.
        if (before instanceof Successor) new Owned().ended(before.pid);
        await this.browser?.close().catch(() => {});
        this.browser = null;
        this.child = next;
        this.record(next.created, { to: next.created });
        return this.connect();
    }

    record(from, about) {
        new Owned().record(this.child.pid, from, about);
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
        // A window on another desktop never has the keyboard, so the page is told that it has.
        if (Quiet.on) {
            const cdp = await context.newCDPSession(this.page);
            await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
        }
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
        if (child instanceof Successor) new Owned().ended(child.pid);
        this.child = null;
    }
}
