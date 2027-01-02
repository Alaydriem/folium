import { spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";

// The whole way of a report: the built app sends a crash, errors and usage to a server on this
// computer, and sends nothing once the person turned both off. No real service is ever asked.
export class ReportsFlow {
    name = "reports";

    // The run gives this flow an app with no sample notebooks.
    bare = true;

    // Made-up words that no report may hold.
    static NOTE = "Quillwort grows beside the rain butt.";
    static FAULT = "Nettlebroth slug count";
    static NOTEBOOK = "Pennywort";
    static OTHER = "Thistledown";
    static FOLDER = "Marrowfield beds";
    static AUTHOR = { name: "Bramble Testwright", email: "bramble@example.invalid" };
    static DEVICE = "Orchard test computer";

    // After a start, the app waits this long before it sends.
    static ROUND = 13_000;

    say(s, line) {
        this.lines.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
        s.note(line);
    }

    async run(s) {
        this.lines = [];
        this.requests = [];
        const server = await this.serve();
        process.env.FOLIUM_TEST_REPORTS = `http://127.0.0.1:${server.address().port}`;
        try {
            await this.share(s);
            await this.faults(s);
            await this.off(s);
            await this.front(s);
        } finally {
            fs.writeFileSync(path.join(s.shots, "flow.txt"), `${this.lines.join("\n")}\n`);
            await this.tidy(s, server);
        }
    }

    async serve() {
        const server = http.createServer((request, response) => {
            const parts = [];
            request.on("data", (part) => parts.push(part));
            request.on("end", () => {
                this.requests.push({
                    method: request.method,
                    url: request.url,
                    headers: request.headers,
                    body: Buffer.concat(parts).toString("utf8"),
                });
                response.writeHead(200, { "Content-Type": "application/json" });
                response.end("{}");
            });
        });
        await new Promise((done) => server.listen(0, "127.0.0.1", done));
        return server;
    }

    async tidy(s, server) {
        delete process.env.FOLIUM_TEST_REPORTS;
        delete process.env.FOLIUM_TEST_FAULT;
        delete process.env.FOLIUM_TEST_NO_FOCUS;
        server.close();
        await s.stop();
        await s.start();
        await this.settings(s, { usage_data: false });
        for (const repo of await s.app.invoke("list_repos")) {
            if ([ReportsFlow.NOTEBOOK, ReportsFlow.OTHER].includes(repo.name)) {
                await s.app.invoke("remove_repo", { repo_id: repo.id });
            }
        }
        await s.reload();
        await s.size(null);
    }

    // The usage events that arrived, by name.
    events() {
        return this.requests
            .filter((request) => request.url === "/batch/")
            .flatMap((request) => JSON.parse(request.body).batch);
    }

    // The crash and error reports that arrived. An envelope is lines of JSON, and its third line
    // is the report.
    crashes() {
        return this.requests
            .filter((request) => request.url === "/api/1/envelope/")
            .map((request) => JSON.parse(request.body.split("\n")[2]));
    }

    names() {
        return this.events().map((event) => event.event);
    }

    kinds() {
        return this.crashes()
            .map((report) => `${this.level(report)} ${report.exception.values[0].type}`)
            .sort();
    }

    // A report of an error does not write its level, which is the usual one.
    level(report) {
        return report.level ?? "error";
    }

    waiting() {
        const folder = path.join(Paths.data, "reports", "waiting");
        return fs.existsSync(folder) ? fs.readdirSync(folder) : [];
    }

    used() {
        return path.join(Paths.data, "reports", "used_day.json");
    }

    async settings(s, change) {
        const settings = await s.app.invoke("get_app_settings");
        await s.app.invoke("set_app_settings", { settings: { ...settings, ...change } });
    }

    // Takes a picture of the window at both sizes, with the part in view. Says where the part was
    // before it was scrolled to. A band holds the part only, over the width of the window: the
    // settings around it show folders of this computer. The parts in `first` must be wholly on
    // the first screen of a phone, which is then pictured as it opens.
    async pictures(s, name, part, { band = false, first = [] } = {}) {
        for (const [size, wide] of Object.entries({ pc: [1440, 900], phone: [390, 844] })) {
            await s.size(wide);
            await s.page.waitForTimeout(600);
            const box = await part.boundingBox();
            const below = box.y + box.height > wide[1];
            const held = size === "phone" ? first : [];
            for (const one of held) {
                const at = await one.boundingBox();
                s.check(
                    at.y >= 0 && at.y + at.height <= wide[1],
                    `${await one.innerText()} is not on the first screen of a phone`,
                );
            }
            if (!held.length) {
                await part.evaluate((el) => el.scrollIntoView({ block: "center" }));
            }
            await s.page.waitForTimeout(300);
            const seen = await (band
                ? part.innerText()
                : s.page.evaluate(() => document.body.innerText));
            for (const [what, word] of this.person()) {
                s.check(!this.holds(seen, word), `the page shows ${what} in ${name}-${size}`);
            }
            if (band) {
                const at = await part.boundingBox();
                await s.page.screenshot({
                    path: path.join(s.shots, `${name}-${size}.png`),
                    clip: { x: 0, y: at.y - 8, width: wide[0], height: at.height + 16 },
                });
            } else {
                await s.shot(`${name}-${size}`);
            }
            this.say(s, `picture ${name}-${size}: below the first screen: ${below ? "yes" : "no"}`);
        }
        await s.size(null);
        await s.page.waitForTimeout(300);
    }

    // The first start, "Share", and the clone of a notebook from a folder.
    async share(s) {
        await s.stop();
        await s.start();
        const main = s.page.getByRole("main");
        await main.getByRole("heading", { name: "Start your notebook" }).waitFor();
        const question = main.locator(".question");
        await question.getByText("Share anonymous usage data?").waitFor();
        await question.getByText("Never your notes or their names.").waitFor();
        const start = main.getByRole("button", { name: "Start a notebook", exact: true });
        await this.pictures(s, "question", question, { first: [question, start] });
        s.check(this.requests.length === 0, "a request before any answer");
        await question.getByRole("button", { name: "Share", exact: true }).click();
        await question.waitFor({ state: "detached" });
        this.say(s, 'first start: the question showed, "Share" was pressed, it went away');
        await s.until("AppUsed", () => this.names().includes("AppUsed"), 30000);
        this.say(s, "the server got AppUsed");

        await this.settings(s, {
            author_name: ReportsFlow.AUTHOR.name,
            author_email: ReportsFlow.AUTHOR.email,
            device_name: ReportsFlow.DEVICE,
        });
        await this.clone(s, ReportsFlow.NOTEBOOK);
        await s.until("NotebookCloned", () => this.names().includes("NotebookCloned"), 30000);
        this.say(s, "a notebook was cloned from a folder: the server got NotebookCloned");
    }

    // A bare repository of made-up notes, which is what the app clones.
    source(s, name) {
        const work = s.folder(`${name}-notes`);
        const note = path.join(work, ReportsFlow.FOLDER, "Quillwort.md");
        fs.mkdirSync(path.dirname(note), { recursive: true });
        fs.writeFileSync(note, `${ReportsFlow.NOTE}\n`);
        const git = (folder, ...args) => {
            const done = spawnSync("git", ["-C", folder, ...args], { encoding: "utf8" });
            s.check(done.status === 0, `git ${args[0]}: ${done.stderr}`);
        };
        git(work, "init", "--initial-branch=main");
        git(work, "add", "-A");
        const who = [
            "-c",
            `user.name=${ReportsFlow.AUTHOR.name}`,
            "-c",
            `user.email=${ReportsFlow.AUTHOR.email}`,
        ];
        git(work, ...who, "commit", "-m", "made-up notes");
        const bare = s.folder(`${name}-server.git`);
        git(s.run, "clone", "--bare", work, bare);
        return bare;
    }

    async clone(s, name) {
        const request = {
            kind: "Clone",
            url: this.source(s, name),
            root: s.folder(name),
            token: null,
            clone_id: name,
            sync: false,
            waiting: null,
        };
        await s.app.invoke("add_repo", { request });
        await s.reload();
    }

    async privacy(s) {
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        const group = s.page.locator(".privacy").locator("visible=true");
        await group.waitFor();
        await group.getByText("Send crash reports", { exact: true }).waitFor();
        await s.until("the ID", async () =>
            /Installation ID [0-9a-f]{4}-[0-9a-f]{4}/.test(await group.innerText()),
        );
        return group;
    }

    switches(group) {
        return ["Send crash reports", "Share usage data"].map((name) =>
            group.getByRole("switch", { name, exact: true }),
        );
    }

    // An error that nothing catches, out of the code of the app. Its words are made up. The page
    // is made to fail in a function of the browser that the app calls on a key.
    async pageFault(s) {
        await s.page.evaluate((words) => {
            const proto = Event.prototype;
            const real = proto.preventDefault;
            window.__faulted = false;
            proto.preventDefault = function () {
                if (!new Error().stack.includes("/_app/immutable/")) return real.call(this);
                proto.preventDefault = real;
                window.__faulted = true;
                throw new TypeError(words);
            };
        }, ReportsFlow.FAULT);
        await s.page.keyboard.press("Control+Shift+F");
        await s.until("the fault in the page", () => s.page.evaluate(() => window.__faulted));
        await s.page.keyboard.press("Escape");
    }

    // One fault in the page, which waits, and two in Rust at the next start.
    async faults(s) {
        const group = await this.privacy(s);
        for (const one of this.switches(group)) {
            s.check((await one.getAttribute("aria-checked")) === "true", "a switch is off");
        }
        await this.pictures(s, "privacy", group, { band: true });

        await this.pageFault(s);
        await s.until("the page error in the box", () =>
            this.waiting().some((file) => file.endsWith(".crash")),
        );
        s.check(this.crashes().length === 0, "the page error went before the next round");
        this.say(s, "one error of the page waits in the box, and the server does not have it");

        await s.stop();
        process.env.FOLIUM_TEST_FAULT = ReportsFlow.FAULT;
        await s.start();
        delete process.env.FOLIUM_TEST_FAULT;
        await s.until("three reports", () => this.crashes().length >= 3, 40000);
        await s.page.waitForTimeout(1000);
        const kinds = this.kinds();
        s.check(
            kinds.join(", ") === "error TypeError, error error, fatal panic",
            `the reports are ${kinds.join(", ")}`,
        );
        this.say(s, `after a new start the server got: ${kinds.join(", ")}`);
        for (const report of this.crashes()) {
            const frames = report.exception.values[0].stacktrace.frames;
            const place = frames.findLast((frame) => frame.filename);
            s.check(place, `no place in a report of the kind ${report.exception.values[0].type}`);
            this.say(s, `${this.level(report)}: ${place.filename}:${place.lineno}`);
        }
        s.check(!this.waiting().length, "a report still waits");
    }

    // Both switches off: a clone, faults and a new start give no request.
    async off(s) {
        const group = await this.privacy(s);
        for (const one of this.switches(group)) {
            await one.click();
            await s.until("the switch off", async () => {
                return (await one.getAttribute("aria-checked")) === "false";
            });
        }
        await s.until("both saved", async () => {
            const saved = await s.app.invoke("get_app_settings");
            return !saved.crash_reports && saved.usage_data === false;
        });
        const before = this.requests.length;

        await s.stop();
        // Else a place or a day that was reported already would hold them back, not the switches.
        fs.rmSync(path.join(Paths.data, "reports", "places.json"));
        fs.rmSync(this.used());
        process.env.FOLIUM_TEST_FAULT = ReportsFlow.FAULT;
        await s.start();
        delete process.env.FOLIUM_TEST_FAULT;
        await this.clone(s, ReportsFlow.OTHER);
        await this.privacy(s);
        await this.pageFault(s);
        await s.page.waitForTimeout(ReportsFlow.ROUND);
        s.check(!this.waiting().length, `a report waits: ${this.waiting().join(", ")}`);
        await s.stop();
        await s.start();
        await s.page.waitForTimeout(ReportsFlow.ROUND);
        s.check(this.requests.length === before, "a request after both were turned off");
        s.check(!this.waiting().length, "a report waits after both were turned off");
        this.say(
            s,
            `both off: a clone, two faults of Rust, one of the page and two starts gave no ` +
                `request (still ${before})`,
        );
        this.search(s);
    }

    // What only this computer and its person hold. The values are never written anywhere.
    person() {
        return [
            ["the name of the computer", os.hostname()],
            ["the name of the user", os.userInfo().username],
            ["the home folder", os.homedir()],
        ];
    }

    holds(text, word) {
        const plain = (value) => value.replaceAll("\\\\", "/").replaceAll("\\", "/").toLowerCase();
        return plain(text).includes(plain(word));
    }

    search(s) {
        const words = [
            ...this.person(),
            ["a note", "Quillwort"],
            ["a folder", "Marrowfield"],
            ["a notebook", ReportsFlow.NOTEBOOK],
            ["the other notebook", ReportsFlow.OTHER],
            ["the words of a fault", "Nettlebroth"],
            ["the author", "Bramble"],
            ["the device", ReportsFlow.DEVICE],
            ["the address", "-server.git"],
            ["the folder of the run", s.run],
            ["the folder of the app", Paths.data],
        ];
        const sent = this.requests.map((request) => JSON.stringify(request)).join("\n");
        const found = words.filter(([, word]) => this.holds(sent, word)).map(([what]) => what);
        s.check(!found.length, `a request holds ${found.join(", ")}`);
        this.say(
            s,
            `${this.requests.length} requests hold none of: ${words.map(([what]) => what).join(", ")}`,
        );
        const written = this.requests.map((request) => ({
            ...request,
            body: request.body
                .split("\n")
                .filter(Boolean)
                .map((line) => JSON.parse(line)),
        }));
        fs.writeFileSync(
            path.join(s.shots, "requests.json"),
            `${JSON.stringify(written, null, 2)}\n`,
        );
    }

    // The window of the app as Windows sees it, and one message to it.
    window(s, what = "look") {
        const script = path.join(Paths.client, "e2e/lib/background.ps1");
        const args = ["-NoProfile", "-File", script, "-Id", String(s.app.child.pid), "-Do", what];
        const done = spawnSync("pwsh", args, { encoding: "utf8" });
        s.check(done.status === 0, `background.ps1 ${what}: ${done.status}`);
        return what === "look" ? JSON.parse(done.stdout) : null;
    }

    // Turns usage on, and says whether the day was counted as a day of use.
    async counted(s) {
        await this.settings(s, { usage_data: true });
        await s.page.waitForTimeout(1500);
        const counted = fs.existsSync(this.used());
        await this.settings(s, { usage_data: false });
        return counted;
    }

    // A day of use counts only while the window is in front.
    async front(s) {
        await s.stop();
        fs.rmSync(this.used(), { force: true });
        await s.start();
        const wrong = [];

        await s.app.invoke("hide_window");
        await s.page.waitForTimeout(500);
        if (await this.counted(s)) wrong.push("a window in the tray counts as in front");
        else this.say(s, "window hidden to the tray: no day of use counted");

        fs.rmSync(this.used(), { force: true });
        await s.stop();
        // Windows on the desktop of a run always gives the focus, so the app is told to hear none.
        process.env.FOLIUM_TEST_NO_FOCUS = "1";
        await s.start();
        delete process.env.FOLIUM_TEST_NO_FOCUS;
        await s.app.invoke("hide_window");
        await s.app.invoke("show_window");
        await s.page.waitForTimeout(500);
        s.check(this.window(s).visible, "the window did not show");
        if (await this.counted(s)) wrong.push("a window with no focus counts as in front");
        else this.say(s, "window shown with no focus: no day of use counted");

        // The same steps with a window that can get the focus, so that the two above mean something.
        fs.rmSync(this.used(), { force: true });
        await s.stop();
        await s.start();
        await s.app.invoke("hide_window");
        await s.app.invoke("show_window");
        await s.page.waitForTimeout(500);
        if (!(await this.counted(s))) wrong.push("a window in front does not count");
        else this.say(s, "window shown with the focus: the day of use counted");
        s.check(!wrong.length, wrong.join(", "));
    }
}
