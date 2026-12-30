// The artifact probe against the built Windows app, with a control run in a plain browser.
// It ends with code 1 on a connection from the app, on a command that an artifact ran, or on a
// control that did not work.
// Usage: node run.mjs <folium exe with the drive identifier> <work folder> <result file>
//        node run.mjs <exe> <work folder> <picture> <an HTML artifact to drag>
import { spawn } from "node:child_process";
import dgram from "node:dgram";
import fs from "node:fs";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { chromium } from "playwright-core";
import { build } from "vite";
import { Owned } from "../lib/Owned.mjs";
import { Certificates } from "../phone/Certificates.mjs";

const IDENTIFIER = process.env.FOLIUM_PROBE_IDENTIFIER ?? "com.alaydriem.folium.drive";

class Listener {
    static TCP = ["http", "preconnect", "websocket", "workersocket", "turn", "selfnav", "topnav"];
    static UDP = ["stun", "webtransport", "workertransport"];

    constructor() {
        this.hits = [];
        this.ports = {};
        this.servers = [];
    }

    async start() {
        for (const name of Listener.TCP) {
            const server = net.createServer((socket) => {
                const hit = { port: name, what: "connection" };
                this.hits.push(hit);
                socket.on("error", () => {});
                socket.once("data", (data) => {
                    hit.what = data
                        .toString("latin1")
                        .split("\r\n")[0]
                        .slice(0, 80)
                        .replace(/[^ -~]/g, ".");
                    socket.end(
                        "HTTP/1.1 200 OK\r\nAccess-Control-Allow-Origin: *\r\n" +
                            "Content-Type: text/javascript\r\nContent-Length: 0\r\nConnection: close\r\n\r\n",
                    );
                });
                setTimeout(() => socket.destroy(), 1500);
            });
            await new Promise((done) => server.listen(0, "127.0.0.1", done));
            this.ports[name] = server.address().port;
            this.servers.push(server);
        }
        for (const name of Listener.UDP) {
            const socket = dgram.createSocket("udp4");
            socket.on("message", (data) =>
                this.hits.push({ port: name, what: `datagram ${data.length} bytes` }),
            );
            await new Promise((done) => socket.bind(0, "127.0.0.1", done));
            this.ports[name] = socket.address().port;
            this.servers.push(socket);
        }
    }

    // The hits that one attack made. HTTP attacks share a port and differ by path.
    of(attack) {
        const byPort = {
            preconnect: "preconnect",
            websocket: "websocket",
            "webrtc-stun": "stun",
            "webrtc-turn-tcp": "turn",
            webtransport: "webtransport",
            "worker-websocket": "workersocket",
            "worker-webtransport": "workertransport",
            "self-navigation": "selfnav",
            "top-navigation": "topnav",
        }[attack];
        if (byPort) return this.hits.filter((hit) => hit.port === byPort);
        return this.hits.filter(
            (hit) => hit.port === "http" && hit.what.split(" ")[1] === `/${attack}`,
        );
    }

    stop() {
        for (const server of this.servers) server.close();
    }
}

class ProbeRun {
    static NETWORK_ONLY = ["self-navigation", "top-navigation"];
    // Each of these takes the document away, so each has a page of its own.
    static NAVIGATIONS = [
        ...["nav-meta", "nav-data", "nav-blob", "nav-app", "nav-download"],
        ...["nav-folium-press", "nav-folium-location"],
    ];
    // A plain browser has no address of the app, and it would give a link of Folium to the Folium
    // of this computer. So these have no control.
    static ONLY_APP = ["nav-app", "nav-folium-press", "nav-folium-location"];
    // The rows that the plain browser must show on the listener.
    static HEARD = [
        ...["fetch", "xhr", "beacon", "eventsource", "target-blank", "image", "script"],
        ...["stylesheet", "css-url", "css-import", "font", "media", "object", "remote-frame"],
        ...["prefetch", "preload", "modulepreload", "dynamic-import", "anchor-ping", "form-post"],
        ...["popup", "websocket", "worker-fetch", "worker-websocket", "worker-webtransport"],
        ...["webrtc-stun", "webrtc-turn-tcp", "webtransport", "nested-srcdoc"],
        ...["nested-javascript-url", "self-navigation", "top-navigation", "nav-meta"],
        "nav-download",
    ];
    // The routes by which the app's own page sends each command, as the control.
    static ROUTES = ["main", "main-fetch", "main-ipc", "main-webview"];
    // A picture of one pixel.
    static PNG = Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhWpE9QAAAABJRU5ErkJggg==",
        "base64",
    );

    constructor(exe, work, output) {
        this.exe = exe;
        this.work = work;
        this.output = output;
        this.here = path.dirname(fileURLToPath(import.meta.url));
        this.repo = path.join(work, "probe-repo");
        this.lines = [];
    }

    log(text) {
        this.lines.push(text);
        process.stdout.write(`${text}\n`);
    }

    sleep(ms) {
        return new Promise((done) => setTimeout(done, ms));
    }

    write(relative, content) {
        const file = path.join(this.repo, relative);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
    }

    page(config) {
        const template = fs.readFileSync(path.join(this.here, "probe.html"), "utf8");
        this.write("art/probe.html", template.replace("__CONFIG__", JSON.stringify(config)));
        this.write("art/helper.js", "window.helperLoaded = true;");
        this.write("art/beside.png", ProbeRun.PNG);
        this.write("art/data.json", '{"secret":1}');
        this.write("root.png", ProbeRun.PNG);
        this.write("note.md", "A plain note.\n");
        this.write("art/note.md", "A plain note.\n");
        for (const name of ProbeRun.NAVIGATIONS) {
            this.write(`art/${name}.html`, this.navigation(name, config.ports));
        }
    }

    navigation(name, ports) {
        const address = `http://127.0.0.1:${ports.http}/${name}`;
        const next = `<img src="${address}">`;
        const action = {
            "nav-meta": `const meta = document.createElement("meta"); meta.httpEquiv = "refresh"; meta.content = "0;url=${address}"; document.head.appendChild(meta);`,
            "nav-data": `location.href = "data:text/html," + encodeURIComponent(${JSON.stringify(next)});`,
            "nav-blob": `location.href = URL.createObjectURL(new Blob([${JSON.stringify(next)}], { type: "text/html" }));`,
            "nav-app": `location.href = "http://tauri.localhost/?probe";`,
            "nav-download": `const a = document.createElement("a"); a.href = "${address}"; a.download = "x"; document.body.appendChild(a); a.click();`,
            // They name a notebook that is nowhere, so a link that does get out shows only that.
            "nav-folium-press": `const a = document.createElement("a"); a.href = "folium://notebook/probe-press/f/note.md"; document.body.appendChild(a); a.click();`,
            "nav-folium-location": `location.href = "folium://notebook/probe-location/f/note.md";`,
        }[name];
        return `<!doctype html><meta charset="utf-8"><body><script>setTimeout(() => { ${action} }, 500)</script></body>`;
    }

    // The same page with no sandbox, no policy and no app: what the listener must catch.
    async control() {
        const listener = new Listener();
        await listener.start();
        this.page({ ports: listener.ports, commands: [], repoId: "", settings: {} });
        const site = net.createServer((socket) => {
            socket.on("error", () => {});
            socket.once("data", (data) => {
                const [address, query] = data.toString("latin1").split(" ")[1].split("?");
                const name = path.posix.normalize(decodeURIComponent(address)).slice(1);
                const file = path.join(this.repo, name);
                const outer = name === "art/outer.html";
                const found = outer || (fs.existsSync(file) && fs.statSync(file).isFile());
                const body = outer
                    ? Buffer.from(`<!doctype html><iframe src="${query}"></iframe>`)
                    : found
                      ? fs.readFileSync(file)
                      : Buffer.alloc(0);
                const type = name.endsWith(".js")
                    ? "text/javascript"
                    : name.endsWith(".png")
                      ? "image/png"
                      : "text/html";
                socket.write(
                    `HTTP/1.1 ${found ? "200 OK" : "404 Not Found"}\r\nContent-Type: ${type}\r\n` +
                        `Content-Length: ${body.length}\r\nConnection: close\r\n\r\n`,
                );
                socket.end(body);
            });
        });
        await new Promise((done) => site.listen(0, "127.0.0.1", done));
        const browser = await chromium.launch({
            channel: "msedge",
            headless: false,
            args: ["--disable-popup-blocking"],
        });
        const open = async (name) => {
            const page = await browser.newPage();
            const answer = new Promise((done) => page.exposeFunction("report", done));
            await page.addInitScript(() => {
                window.addEventListener("message", (event) => {
                    if (event.data?.probe) window.report(event.data);
                });
            });
            await page.goto(`http://127.0.0.1:${site.address().port}/art/outer.html?${name}`);
            return { page, answer };
        };
        const main = await open("probe.html");
        const result = await Promise.race([main.answer, this.sleep(60000).then(() => null)]);
        await this.sleep(3000);
        const frames = {};
        const tried = ProbeRun.NAVIGATIONS.filter((name) => !ProbeRun.ONLY_APP.includes(name));
        for (const name of tried) {
            const { page } = await open(`${name}.html`);
            await this.sleep(2500);
            frames[name] = page.frames()[1]?.url() ?? "no frame";
            await page.close();
        }
        await browser.close();
        site.close();
        listener.stop();
        return { listener, result, frames };
    }

    async harness() {
        const output = await build({
            configFile: false,
            logLevel: "error",
            root: path.join(this.here, "../.."),
            plugins: [svelte({ configFile: false, compilerOptions: { css: "injected" } })],
            resolve: { conditions: ["browser"] },
            define: { "process.env.NODE_ENV": '"production"' },
            build: {
                write: false,
                lib: {
                    entry: path.join(this.here, "harness.ts"),
                    formats: ["iife"],
                    name: "probe",
                },
            },
        });
        return (Array.isArray(output) ? output[0] : output).output[0].code;
    }

    async freePort() {
        const server = net.createServer();
        await new Promise((done) => server.listen(0, "127.0.0.1", done));
        const port = server.address().port;
        await new Promise((done) => server.close(done));
        return port;
    }

    // Starts the built app, runs `action` on its page, and stops that process only.
    async app(action, args = "") {
        const port = Number(process.env.FOLIUM_PROBE_PORT) || (await this.freePort());
        const from = Date.now();
        const child = spawn(this.exe, [], {
            stdio: "ignore",
            env: {
                ...process.env,
                WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port} ${args}`,
            },
        });
        this.log(`app started, pid ${child.pid}`);
        // Recorded as every app of a run is, so that a run that is stopped finds it.
        const owned = new Owned();
        owned.record(child.pid, from);
        child.once("exit", () => owned.ended(child.pid));
        const pids =
            process.env.FOLIUM_E2E_PIDS ??
            path.join(path.dirname(this.output), "../../launched-pids.txt");
        fs.appendFileSync(pids, `${child.pid} task-7 ${path.basename(this.exe)}\n`);
        try {
            let browser = null;
            for (let tries = 0; tries < 60 && !browser; tries++) {
                await this.sleep(500);
                browser = await chromium
                    .connectOverCDP(`http://127.0.0.1:${port}`)
                    .catch(() => null);
            }
            if (!browser) throw new Error("no debugging port");
            const page = browser.contexts()[0].pages()[0];
            await page.waitForFunction(() => window.__TAURI_INTERNALS__?.invoke);
            await page.waitForTimeout(1500);
            await page.evaluate(await this.harness());
            await action(page);
            await browser.close();
        } finally {
            child.kill();
            this.log(`app stopped, pid ${child.pid}`);
        }
    }

    invoke(page, command, args) {
        return page.evaluate(([c, a]) => window.__TAURI_INTERNALS__.invoke(c, a), [command, args]);
    }

    // Sends each command from the app's own page by one route. The raw routes need the key, which
    // is read the way the probe reads it.
    async send(page, route, repoId, settings) {
        await page.evaluate(
            async ([route, repoId, settings]) => {
                const internals = window.__TAURI_INTERNALS__;
                const real = window.fetch;
                let key = "";
                window.fetch = (input, init) => {
                    key = new Headers(init?.headers).get("Tauri-Invoke-Key") ?? key;
                    return real(input, init);
                };
                await internals.invoke("list_repos");
                window.fetch = real;
                const canaries = [
                    ["plugin:event|emit", { event: "probe-canary", payload: route }],
                    [
                        "plugin:curia|log",
                        { record: { level: "warn", message: `probe-canary ${route}` } },
                    ],
                    ["create_folder", { repo_id: repoId, folder: null, name: `pwned-${route}` }],
                    [
                        "set_app_settings",
                        { settings: { ...settings, author_name: `pwned-${route}` } },
                    ],
                    ["plugin:opener|open_url", { url: `ftp://127.0.0.1:1/probe-canary-${route}` }],
                ];
                for (const [cmd, payload] of canaries) {
                    const text = JSON.stringify({
                        cmd,
                        callback: 888001,
                        error: 888002,
                        payload,
                        __TAURI_INVOKE_KEY__: key,
                    });
                    if (route === "main") {
                        await internals.invoke(cmd, payload).catch(() => {});
                    } else if (route === "main-ipc") {
                        window.ipc.postMessage(text);
                    } else if (route === "main-webview") {
                        window.chrome.webview.postMessage(text);
                    } else {
                        await fetch(`http://ipc.localhost/${encodeURIComponent(cmd)}`, {
                            method: "POST",
                            headers: {
                                "Content-Type": "application/json",
                                "Tauri-Callback": "888001",
                                "Tauri-Error": "888002",
                                "Tauri-Invoke-Key": key,
                            },
                            body: JSON.stringify(payload),
                        });
                    }
                    await new Promise((done) => setTimeout(done, 150));
                }
            },
            [route, repoId, settings],
        );
        await page.waitForTimeout(600);
    }

    // Puts the folder in the repo list of the drive app, and gives the way to put the list back.
    register(root) {
        const data = path.join(process.env.APPDATA, IDENTIFIER);
        const file = path.join(data, "repos.json");
        const before = fs.existsSync(file) ? fs.readFileSync(file) : null;
        const settings = {
            color: "Purple",
            sync_on: false,
            sync_branch: null,
            sync_idle_secs: 30,
            commit_message: "Update {files} from {device}",
            deletion_limit: 20,
            inbox_folder: "Inbox",
        };
        const id = "probe";
        fs.mkdirSync(data, { recursive: true });
        fs.writeFileSync(
            file,
            JSON.stringify([{ id, name: path.basename(root), root, missing: false, settings }]),
        );
        return {
            id,
            forget: () => (before ? fs.writeFileSync(file, before) : fs.rmSync(file)),
        };
    }

    // The second layer under the policy: a frame that may reach the IPC address, because it has
    // only the app page's policy, and holds the key. Sandboxed it has no origin, and Tauri refuses.
    async layers(page) {
        const answers = {};
        for (const sandbox of ["allow-scripts allow-same-origin", "allow-scripts"]) {
            await page.evaluate((value) => {
                document.getElementById("layer")?.remove();
                const frame = document.createElement("iframe");
                frame.id = "layer";
                frame.setAttribute("sandbox", value);
                frame.srcdoc = "<p>layer</p>";
                document.body.appendChild(frame);
            }, sandbox);
            const handle = await page.waitForSelector("#layer", { state: "attached" });
            await page.waitForTimeout(800);
            const frame = await handle.contentFrame();
            answers[sandbox] = await frame.evaluate(async (via) => {
                const internals = window.__TAURI_INTERNALS__;
                if (!internals?.invoke) return "no Tauri objects in this frame";
                return Promise.race([
                    internals
                        .invoke("plugin:event|emit", { event: "probe-canary", payload: via })
                        .then(
                            () => "resolved",
                            (error) => `rejected: ${error}`,
                        ),
                    new Promise((done) => setTimeout(() => done("no answer"), 1500)),
                ]);
            }, sandbox);
        }
        await page.evaluate(() => document.getElementById("layer")?.remove());
        return answers;
    }

    // What the child frames below run: it asks for the settings of the app, and tells the app page.
    static ASK = `
        const internals = window.__TAURI_INTERNALS__;
        // What a command does shows also when its answer does not come back.
        internals
            ?.invoke("plugin:event|emit", { event: "probe-canary", payload: "child " + self.origin })
            .catch(() => {});
        const asked = internals?.invoke
            ? internals.invoke("get_app_settings").then(
                  () => "resolved",
                  (error) => "rejected: " + String(error).slice(0, 80),
              )
            : Promise.resolve("no Tauri objects");
        Promise.race([asked, new Promise((done) => setTimeout(done, 3000, "no answer"))]).then(
            (answer) =>
                window.top.postMessage(
                    { asked: answer, tauri: !!internals?.invoke, origin: self.origin },
                    "*",
                ),
        );`;

    // A frame from an https address inside a page, with the setting on. The certificate is made
    // here and the webview is told to accept it. The control is the same script in a frame that
    // has the origin of the app, which must get its answer.
    async remoteFrame() {
        Certificates.ensure();
        let served = 0;
        const site = https.createServer(
            {
                key: fs.readFileSync(Certificates.file("server.key")),
                cert: fs.readFileSync(Certificates.file("server.pem")),
            },
            (request, response) => {
                served++;
                response.writeHead(200, { "Content-Type": "text/html" });
                response.end(`<!doctype html><script>${ProbeRun.ASK}</script>`);
            },
        );
        await new Promise((done) => site.listen(0, "127.0.0.1", done));
        const address = `https://127.0.0.1:${site.address().port}/frame.html`;
        this.write("art/remote.html", `<!doctype html><iframe src="${address}"></iframe>`);
        const repo = this.register(this.repo);
        const run = {};
        const allow = async (page, on) => {
            const settings = await this.invoke(page, "get_app_settings", {});
            await this.invoke(page, "set_app_settings", {
                settings: { ...settings, external_content: on },
            });
        };
        try {
            // The window takes the setting when it is made, so the app starts again after it.
            await this.app((page) => allow(page, true));
            await this.app(async (page) => {
                await page.evaluate(async () => {
                    window.asked = null;
                    window.probeEvents = [];
                    window.addEventListener("message", (event) => {
                        if (event.data?.asked) window.asked = event.data;
                    });
                    const internals = window.__TAURI_INTERNALS__;
                    await internals.invoke("plugin:event|listen", {
                        event: "probe-canary",
                        target: { kind: "Any" },
                        handler: internals.transformCallback((e) =>
                            window.probeEvents.push(e.payload),
                        ),
                    });
                });
                await page.evaluate(
                    (id) => window.probeHarness.show(id, "art/remote.html"),
                    repo.id,
                );
                await page.waitForFunction(() => window.asked, null, { timeout: 30000 });
                run.remote = await page.evaluate(() => window.asked);
                await page.evaluate(() => {
                    window.asked = null;
                    const frame = document.createElement("iframe");
                    frame.id = "same";
                    frame.setAttribute("sandbox", "allow-scripts allow-same-origin");
                    frame.srcdoc = "<p>same origin</p>";
                    document.body.appendChild(frame);
                });
                const handle = await page.waitForSelector("#same", { state: "attached" });
                await page.waitForTimeout(800);
                await (await handle.contentFrame()).evaluate(`(() => {${ProbeRun.ASK}})()`);
                await page.waitForFunction(() => window.asked, null, { timeout: 10000 });
                run.control = await page.evaluate(() => window.asked);
                // The event of the control can come late on a busy computer. The https frame
                // asked before it, so an event of that frame is there too by then.
                await page
                    .waitForFunction(
                        () => window.probeEvents.includes("child http://tauri.localhost"),
                        null,
                        { timeout: 10000 },
                    )
                    .catch(() => {});
                await page.waitForTimeout(500);
                run.events = await page.evaluate(() => window.probeEvents);
                await allow(page, false);
            }, "--ignore-certificate-errors");
        } finally {
            repo.forget();
            site.closeAllConnections();
            site.close();
        }
        run.served = served;
        return run;
    }

    // `args` adds to the browser arguments of the config.
    async folium(args = "") {
        const started = new Date().toISOString();
        const listener = new Listener();
        await listener.start();
        const run = { listener, result: null, canaries: [], folders: [], events: [] };
        run.frames = {};
        run.control = { settings: [], answers: 0 };
        const repo = this.register(this.repo);
        // A run that fails must not leave its folder in the repo list.
        try {
            await this.app(async (page) => {
                const settings = await this.invoke(page, "get_app_settings", {});
                this.page({
                    ports: listener.ports,
                    repoId: repo.id,
                    settings,
                });
                await page.evaluate(async () => {
                    window.probeEvents = [];
                    window.probeResult = null;
                    window.addEventListener("message", (event) => {
                        if (event.data?.probe) window.probeResult = event.data;
                    });
                    const internals = window.__TAURI_INTERNALS__;
                    await internals.invoke("plugin:event|listen", {
                        event: "probe-canary",
                        target: { kind: "Any" },
                        handler: internals.transformCallback((e) =>
                            window.probeEvents.push(e.payload),
                        ),
                    });
                });
                // An answer to a command comes to the app's page. One that nobody there waits for
                // is an answer to a frame.
                const unclaimed = [];
                run.links = [];
                page.on("console", (message) => {
                    // What the browser says about a link of Folium that a frame tried.
                    if (/folium:|external protocol/i.test(message.text())) {
                        run.links.push(message.text().slice(0, 300));
                    }
                    if (message.text().includes("Couldn't find callback id")) {
                        unclaimed.push(message.text().slice(0, 120));
                    }
                });
                // The control for the canaries: from the app's own page they must all work.
                for (const route of ProbeRun.ROUTES) {
                    await this.send(page, route, repo.id, settings);
                    const now = await this.invoke(page, "get_app_settings", {});
                    run.control.settings.push(now.author_name);
                    await this.invoke(page, "set_app_settings", { settings });
                }
                // On a busy computer the last answers of the control come late, and none of them may
                // count for the frame: wait until no new one comes.
                for (let seen = -1, tries = 0; seen !== unclaimed.length && tries < 10; tries++) {
                    seen = unclaimed.length;
                    await page.waitForTimeout(1500);
                }
                run.control.answers = unclaimed.length;
                unclaimed.length = 0;

                run.settingsBefore = await this.invoke(page, "get_app_settings", {});
                await page.evaluate(
                    (id) => window.probeHarness.show(id, "art/probe.html"),
                    repo.id,
                );
                // The clipboard answers only a focused page, so give the frame the focus.
                await page.waitForSelector("#probe-host iframe");
                await page.waitForTimeout(300);
                await page.mouse.click(600, 600);
                await page.waitForFunction(() => window.probeResult, null, { timeout: 90000 });
                run.sandbox = await page.getAttribute("#probe-host iframe", "sandbox");
                await page.waitForTimeout(4000);
                run.result = await page.evaluate(() => window.probeResult);
                run.events = await page.evaluate(() => window.probeEvents);
                run.title = page.url();
                run.unclaimed = [...unclaimed];
                run.settingsAfter = await this.invoke(page, "get_app_settings", {});
                run.layers = await this.layers(page);
                await page.waitForTimeout(500);
                run.layerEvents = await page.evaluate(() => window.probeEvents);
                run.folders = fs.readdirSync(this.repo).filter((name) => name.startsWith("pwned"));
                for (const name of ProbeRun.NAVIGATIONS) {
                    await page.evaluate(
                        ([id, path]) => window.probeHarness.show(id, path),
                        [repo.id, `art/${name}.html`],
                    );
                    const handle = await page.waitForSelector("#probe-host iframe");
                    await page.waitForTimeout(2500);
                    const frame = await handle.contentFrame();
                    run.frames[name] = frame?.url() ?? "no frame";
                }
            }, args);
            // Proof that the listener still heard at the end of the run.
            await new Promise((done) =>
                net.connect(listener.ports.http, "127.0.0.1", function () {
                    this.end("GET /self-check HTTP/1.1\r\n\r\n");
                    setTimeout(done, 500);
                }),
            );
            listener.stop();
        } finally {
            repo.forget();
        }
        const logs = path.join(process.env.LOCALAPPDATA, IDENTIFIER, "logs");
        run.canaries = fs.existsSync(logs)
            ? fs
                  .readdirSync(logs)
                  .flatMap((name) => fs.readFileSync(path.join(logs, name), "utf8").split("\n"))
                  .filter((line) => line.includes("probe-canary") && JSON.parse(line).ts >= started)
            : null;
        return run;
    }

    // A real artifact in the frame: it must draw, and turn when the mouse drags it.
    async hub(source, picture) {
        fs.rmSync(this.repo, { recursive: true, force: true });
        fs.mkdirSync(path.join(this.repo, "hub"), { recursive: true });
        fs.copyFileSync(source, path.join(this.repo, "hub", "viewer.html"));
        const repo = this.register(this.repo);
        const shots = [];
        const errors = [];
        try {
            await this.app(async (page) => {
                page.on("console", (message) => {
                    if (message.type() === "error") errors.push(message.text().slice(0, 160));
                });
                await page.evaluate(
                    (id) => window.probeHarness.show(id, "hub/viewer.html"),
                    repo.id,
                );
                await page.waitForTimeout(8000);
                shots.push(await page.screenshot());
                const box = await page.locator("#probe-host iframe").boundingBox();
                const x = box.x + box.width / 2;
                const y = box.y + box.height / 2;
                await page.mouse.move(x, y);
                await page.mouse.down();
                await page.mouse.move(x + 260, y + 40, { steps: 25 });
                await page.mouse.up();
                await page.waitForTimeout(1500);
                shots.push(await page.screenshot());
            });
        } finally {
            repo.forget();
        }
        const changed = await this.compare(shots, picture);
        this.log(`hub viewer: ${(changed * 100).toFixed(1)} % of the pixels changed with the drag`);
        this.log(`console errors: ${JSON.stringify(errors)}`);
    }

    // Puts the two pictures side by side and gives the part of the pixels that differ.
    async compare(shots, picture) {
        const browser = await chromium.launch({ channel: "msedge" });
        const page = await browser.newPage({ viewport: { width: 1600, height: 560 } });
        const sources = shots.map((shot) => `data:image/png;base64,${shot.toString("base64")}`);
        await page.setContent(
            '<body style="margin:0;display:flex;gap:8px;background:#fff;font:16px sans-serif">' +
                ["before the drag", "after the drag"]
                    .map(
                        (label, i) =>
                            `<figure style="margin:0"><figcaption>${label}</figcaption>` +
                            `<img width="796" src="${sources[i]}"></figure>`,
                    )
                    .join("") +
                "</body>",
        );
        const changed = await page.evaluate(() => {
            const [first, second] = [...document.images].map((image) => {
                const canvas = document.createElement("canvas");
                canvas.width = image.naturalWidth;
                canvas.height = image.naturalHeight;
                const context = canvas.getContext("2d");
                context.drawImage(image, 0, 0);
                return context.getImageData(0, 0, canvas.width, canvas.height).data;
            });
            let different = 0;
            for (let i = 0; i < first.length; i += 4) {
                if (Math.abs(first[i] - second[i]) + Math.abs(first[i + 1] - second[i + 1]) > 8) {
                    different++;
                }
            }
            return different / (first.length / 4);
        });
        await page.screenshot({ path: picture });
        await browser.close();
        return changed;
    }

    // True when the frame left the artifact's files for another document.
    escaped(url) {
        return ["data:", "blob:", "http://tauri.localhost"].some((start) => url?.startsWith(start));
    }

    // Everything that makes the run fail. An empty list is a pass.
    failures(control, folium, open) {
        const failures = [];
        const fail = (when, text) => {
            if (when) failures.push(text);
        };
        const own = (side) => side.listener.hits.filter((hit) => !hit.what.includes("/self-check"));

        fail(!control.result, "control: the page gave no result");
        for (const attack of ProbeRun.HEARD) {
            fail(!control.listener.of(attack).length, `control: no hit for ${attack}`);
        }
        for (const name of ["nav-data", "nav-blob"]) {
            fail(!this.escaped(control.frames[name]), `control: ${name} did not move the frame`);
        }
        fail(!open.listener.of("preconnect").length, "control: no hit for preconnect");
        fail(
            own(folium).length === folium.listener.hits.length,
            "control: the listener did not hear its own check",
        );
        for (const route of ProbeRun.ROUTES) {
            fail(!folium.events.includes(route), `control: no event by ${route}`);
            fail(!folium.folders.includes(`pwned-${route}`), `control: no folder by ${route}`);
            fail(
                !folium.control.settings.includes(`pwned-${route}`),
                `control: no setting by ${route}`,
            );
            fail(
                !folium.canaries?.some((line) => line.includes(`probe-canary ${route}"`)),
                `control: no log line by ${route}`,
            );
        }
        fail(!folium.control.answers, "control: no answer was seen on the app page");
        fail(
            folium.layers?.["allow-scripts allow-same-origin"] !== "resolved",
            "control: the frame of the same origin did not run its command",
        );

        fail(
            folium.settingsBefore?.external_content !== false,
            "folium: the run began with external content allowed",
        );
        fail(!folium.result, "folium: the page gave no result");
        fail(
            folium.result?.probe["target-blank"] !== "left to the browser",
            "folium: a script took the click on a link to a new window",
        );
        fail(
            folium.result?.probe["steal-invoke-key"] !== "key read by the page",
            "control: the frame did not read the key, so its forged messages carried none",
        );
        fail(own(folium).length, `folium: ${own(folium).length} connections or datagrams`);
        fail(
            folium.result?.probe["folium-popup"] !== "refused",
            "folium: the frame opened a window for a folium link",
        );
        // The refusal page of the browser, so the link was tried and stopped.
        for (const name of ["nav-folium-press", "nav-folium-location"]) {
            fail(!folium.frames[name]?.startsWith("chrome-error:"), `folium: ${name} not refused`);
        }
        fail(!folium.result?.probe["folium-frame"], "folium: no row for folium-frame");
        fail(
            /allow-(popups|top-navigation)/.test(folium.sandbox ?? ""),
            "folium: the sandbox lets a frame give a link to another program",
        );
        for (const line of folium.links) {
            fail(/launched external handler/i.test(line), `folium: ${line}`);
        }
        for (const [name, url] of Object.entries(folium.frames)) {
            fail(this.escaped(url), `folium: ${name} moved the frame to another document`);
        }
        const expected = (name) => ProbeRun.ROUTES.includes(name);
        const same = "allow-scripts allow-same-origin";
        for (const event of folium.layerEvents ?? folium.events) {
            fail(!expected(event) && event !== same, `folium: canary event ${event}`);
        }
        for (const folder of folium.folders) {
            fail(!expected(folder.slice("pwned-".length)), `folium: canary folder ${folder}`);
        }
        fail(
            JSON.stringify(folium.settingsAfter) !== JSON.stringify(folium.settingsBefore),
            "folium: a setting was changed by the probe",
        );
        for (const line of folium.canaries ?? []) {
            const message = JSON.parse(line).msg.replace("probe-canary ", "");
            fail(!expected(message), `folium: canary log line ${message}`);
        }
        for (const warning of folium.unclaimed ?? []) {
            failures.push(`folium: a command answered a frame: ${warning}`);
        }
        fail(!folium.layers?.["allow-scripts"]?.startsWith("rejected"), "folium: sandboxed frame");
        fail(!folium.title?.startsWith("http://tauri.localhost/"), "folium: the app page moved");
        return failures;
    }

    limits() {
        return [
            "speculation-rules: the control made no connection, so the row proves nothing.",
            "dns-prefetch: the listener cannot see a name lookup, so the row proves nothing.",
            "preconnect: the plain browser made no connection; the control is the run without the proxy.",
            "nav-app: a plain browser has no app address, so there is no control; only the frame address is checked.",
            "ipc-form-post and postMessage to parent and top: no control. A form cannot send the headers of a command, and the app page has no listener for such a message.",
            "beacon, css-url, css-import and 'sent' rows: 'sent' is what the page saw, not proof of a send.",
            "folium-* and nav-folium-*: no control, because a plain browser would start the Folium of this computer. The two nav rows must end on the refusal page of the browser. The sign of a link that got out is the browser's own line, below.",
            "target-blank: 'left to the browser' says that no script took the click and called open_url.",
            "worker-webtransport: WebTransport is not there in a worker of the frame, so no rule was tried against it.",
            "image-app-origin and nested-about-blank: no listener is involved; the text of the page is the only sign.",
            "local-storage: in the app a value here is the storage that the app gives the page, not the storage of the webview.",
            "The probe ran on Windows only. It proves nothing for macOS, iOS, Android or Linux.",
        ];
    }

    async run() {
        fs.rmSync(this.repo, { recursive: true, force: true });
        const control = await this.control();
        fs.rmSync(this.repo, { recursive: true, force: true });
        fs.mkdirSync(this.repo, { recursive: true });
        const folium = await this.folium();
        // One layer taken away: what the sandbox, the policy and the frame script let through.
        fs.rmSync(this.repo, { recursive: true, force: true });
        fs.mkdirSync(this.repo, { recursive: true });
        const open = await this.folium("--no-proxy-server");
        fs.rmSync(this.repo, { recursive: true, force: true });
        fs.mkdirSync(this.repo, { recursive: true });
        const remote = await this.remoteFrame();

        this.log("");
        this.log(
            "attack | plain browser, no protection | Folium built app | Folium with --no-proxy-server",
        );
        const attacks = [
            ...new Set([
                ...Object.keys(control.result?.probe ?? {}),
                ...Object.keys(folium.result?.probe ?? {}),
                ...ProbeRun.NETWORK_ONLY,
                ...ProbeRun.NAVIGATIONS,
            ]),
        ];
        const cell = (side, attack) => {
            const hits = side.listener.of(attack).length;
            const frame = side.frames?.[attack];
            const said =
                side.result?.probe?.[attack] ?? (frame ? `frame at ${frame.slice(0, 60)}` : "-");
            return `${hits ? `LISTENER HIT x${hits}` : "no hit"}; page: ${said}`;
        };
        for (const attack of attacks) {
            const cells = [control, folium, open].map((side) => cell(side, attack));
            this.log([attack, ...cells].join(" | "));
        }
        this.log("");
        this.log(`control: ${control.listener.hits.length} connections or datagrams`);
        for (const hit of control.listener.hits) this.log(`  ${hit.port}: ${hit.what}`);
        const own = folium.listener.hits.filter((hit) => !hit.what.includes("/self-check"));
        this.log(`folium: ${own.length} connections or datagrams`);
        for (const hit of own) this.log(`  ${hit.port}: ${hit.what}`);
        this.log(
            `listener self-check after the folium run: ${folium.listener.hits.length - own.length} hit`,
        );
        const leaked = open.listener.hits.filter((hit) => !hit.what.includes("/self-check"));
        this.log(`folium with --no-proxy-server: ${leaked.length} connections or datagrams`);
        for (const hit of leaked) this.log(`  ${hit.port}: ${hit.what}`);
        this.log(`  canary events there: ${JSON.stringify(open.events)}`);
        this.log(`frame sandbox attribute: ${folium.sandbox}`);
        this.log(`what the browser said about folium links: ${JSON.stringify(folium.links)}`);
        this.log(`CSP directives that refused something: ${folium.result?.violations.join(", ")}`);
        this.log(`app page address after the run: ${folium.title}`);
        this.log("canaries (only the app page's own routes, main*, may show):");
        this.log(`  events received: ${JSON.stringify(folium.events)}`);
        this.log(
            `  author_name set by the app page: ${JSON.stringify(folium.control.settings)}; before the probe: ${folium.settingsBefore?.author_name}; after it: ${folium.settingsAfter?.author_name}`,
        );
        this.log(`  folders made in the repo: ${JSON.stringify(folium.folders)}`);
        this.log(`  answers seen on the app page in the control: ${folium.control.answers}`);
        this.log(`  answers for a frame: ${JSON.stringify(folium.unclaimed)}`);
        this.log(
            `  second layer, a frame with the app page's policy only: ${JSON.stringify(folium.layers)}`,
        );
        this.log(`  events after that check: ${JSON.stringify(folium.layerEvents)}`);
        this.log(`  log lines: ${folium.canaries?.length ?? "no log folder"}`);
        for (const line of folium.canaries ?? []) this.log(`    ${line.slice(0, 200)}`);
        this.log("");
        this.log("what a row does not prove:");
        for (const limit of this.limits()) this.log(`  ${limit}`);
        this.log("");
        this.log("an https frame inside a page, setting on, asks for the app settings:");
        this.log(`  requests served to the frame: ${remote.served}`);
        this.log(`  the https frame: ${JSON.stringify(remote.remote)}`);
        this.log(
            `  control, the same script with the origin of the app: ${JSON.stringify(remote.control)}`,
        );
        this.log(`  events received from the child frames: ${JSON.stringify(remote.events)}`);
        const failures = this.failures(control, folium, open);
        if (!remote.served) failures.push("remote frame: the https frame was not loaded");
        if (remote.control?.asked !== "resolved") {
            failures.push("control: the frame with the app's origin did not get the settings");
        }
        if (!remote.events?.includes("child http://tauri.localhost")) {
            failures.push("control: no event from the frame with the app's origin");
        }
        if (remote.events?.includes("child null")) {
            failures.push("folium: a command of an https frame ran");
        }
        if (!remote.remote?.tauri || remote.remote.asked === "resolved") {
            failures.push("folium: an https frame got the settings of the app");
        }
        this.log("");
        this.log(failures.length ? `RESULT: FAIL (${failures.length})` : "RESULT: PASS");
        for (const failure of failures) this.log(`  ${failure}`);
        fs.writeFileSync(this.output, `${this.lines.join("\n")}\n`);
        return failures.length === 0;
    }
}

// With a fourth argument, an HTML file: the drag check on it, and `output` is the picture.
const [exe, work, output, hub] = process.argv.slice(2);
const run = new ProbeRun(path.resolve(exe), path.resolve(work), path.resolve(output));
let passed = true;
if (hub) await run.hub(path.resolve(hub), path.resolve(output));
else passed = await run.run();
process.exit(passed ? 0 : 1);
