import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";

// A Markdown file that is in no notebook, given to Folium by the system.
export class OutsideFileFlow {
    name = "outside file";
    // It makes a notebook of its own, so that the list holds no sample.
    bare = true;

    static README = "docs/README.md";
    static CHANGELOG = "CHANGELOG.md";
    static MAP = "docs/soil-map.html";
    static TEXT = [
        "# Soil logger",
        "",
        "Reads the made-up probes in the beds.",
        "",
        "See the [changelog](../CHANGELOG.md).",
        "",
        "[[Water plan]]",
        "",
        "![[soil-map.html]]",
        "",
        "The probes are read each hour.",
        "",
    ].join("\n");
    static TYPED = "Typed in Folium.";
    // Its first heading is not its file name, so the file name stays the title.
    static CHANGES = "# Changes in soil-logger\n\nThe first made-up version.\n";
    static CHANGED = "# Changes in soil-logger\n\nA second probe in the north bed.\n";
    static PAGE =
        '<!doctype html><title>Soil map</title><body style="background:#e8e2d0;color:#222">' +
        "<h1>Soil map</h1><p>North bed: damp. South bed: dry.</p>";
    static KEYS = [
        "HKCU\\Software\\Classes\\Folium.Markdown",
        "HKCU\\Software\\Folium\\Capabilities",
    ];
    static SIZE = [1440, 1200];

    async run(s) {
        const before = this.registered();
        let id = null;
        try {
            const root = this.project(s);
            id = await this.notebook(s);
            await this.opened(s);
            await this.page(s);
            await this.typed(s);
            await this.second(s);
            await this.changed(s);
            await this.linked(s);
            await this.restarted(s);
            await this.gone(s);
            this.clean(s, root);
            await this.settings(s);
            this.untouched(s, before);
        } catch (error) {
            // The app is cleaned up below, so the picture of the failure is taken first.
            await s.shot("pc-outside-fail").catch(() => {});
            throw error;
        } finally {
            await this.leave(s, id);
        }
    }

    // What the system holds about Folium and Markdown files now, as text.
    registered() {
        return OutsideFileFlow.KEYS.map((key) => {
            const asked = spawnSync("reg", ["query", key, "/s"], { encoding: "utf8" });
            return asked.status === 0 ? asked.stdout : "";
        }).join("\n");
    }

    untouched(s, before) {
        const after = this.registered();
        s.check(after === before, "a test program wrote itself into the system");
        const name = path.basename(Paths.exe).toLowerCase();
        s.check(!after.toLowerCase().includes(name), "the system names the test program");
        s.note("the test program wrote nothing into the system");
    }

    git(s, root, ...args) {
        const done = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
        s.check(done.status === 0, `git ${args.join(" ")}: ${done.stderr}`);
        return done.stdout;
    }

    // A git repo of another program, with one version, so that git can tell of a change.
    project(s) {
        const root = s.folder("outside/soil-logger");
        s.repos.soil = { root };
        fs.mkdirSync(root, { recursive: true });
        this.git(s, root, "init", "--initial-branch=main");
        this.git(s, root, "config", "core.autocrlf", "false");
        // The person can have a list of their own that leaves out folders such as `docs`.
        this.git(s, root, "config", "core.excludesFile", "");
        s.write("soil", OutsideFileFlow.README, OutsideFileFlow.TEXT);
        s.write("soil", OutsideFileFlow.CHANGELOG, OutsideFileFlow.CHANGES);
        s.write("soil", OutsideFileFlow.MAP, OutsideFileFlow.PAGE);
        this.git(s, root, "add", "-A");
        const who = ["-c", "user.name=Soil Logger", "-c", "user.email=soil@example.invalid"];
        this.git(s, root, ...who, "-c", "commit.gpgsign=false", "commit", "-m", "First save");
        return root;
    }

    async notebook(s) {
        const root = s.folder("outside/Garden");
        s.repos.Garden = { root };
        s.write("Garden", "Water plan.md", "# Water plan\n\nMint on Monday.\n");
        const git = spawnSync("git", ["init", "--initial-branch=main", root]);
        s.check(git.status === 0, "no git repo for the notebook");
        return (await s.addRepo(root)).id;
    }

    // The screen of the chosen tab.
    shown(s) {
        return s.page.locator(".screen:not([hidden])");
    }

    chosen(s) {
        return s.page.locator('.strip [role="tab"][aria-selected="true"]');
    }

    async tab(s, name) {
        await s.tabs().filter({ hasText: name }).click();
        await s.until(`the tab ${name}`, async () =>
            (await this.chosen(s).innerText()).includes(name),
        );
    }

    // The text on the disk is compared as bytes, so that a changed line end counts.
    holds(s, relative, text) {
        return fs.readFileSync(s.file("soil", relative)).equals(Buffer.from(text));
    }

    // A second start, as Windows does it. It gives its file to the first one and ends.
    async press(s, file) {
        const child = spawn(Paths.exe, [file], { stdio: "ignore" });
        await s.until("the end of the second start", () => child.exitCode !== null, 15000);
    }

    async readme(s) {
        await s.titled("README");
        await this.shown(s).getByText("Not in a notebook", { exact: true }).waitFor();
        await s.until("the folder over the title", async () => {
            const folder = await this.shown(s).locator(".folder .path").textContent();
            return folder.replace(/\s+/g, " ").trim() === "soil-logger / docs";
        });
    }

    async opened(s) {
        await s.reset();
        await s.page.waitForTimeout(1200);
        await s.stop();
        await s.start([s.file("soil", OutsideFileFlow.README)]);
        await s.size(OutsideFileFlow.SIZE);
        await this.readme(s);
        s.check((await s.tabs().count()) === 1, "the start did not give one tab");
        await this.waiting(s);
        await s.page.waitForTimeout(500);
        await s.shot("pc-outside-note");
        s.note("a start with a file of a git repo opens it, not in a notebook");
    }

    load(s) {
        return this.shown(s).locator(".cm-page").getByRole("button", { name: "Load", exact: true });
    }

    frames(s) {
        return this.shown(s).locator("iframe");
    }

    // The page shows its name and "Load", and there is no frame for it.
    async waiting(s) {
        await this.load(s).waitFor();
        await this.shown(s)
            .locator(".cm-page")
            .getByText("soil-map.html", { exact: true })
            .waitFor();
        s.check((await this.frames(s).count()) === 0, "a frame before the click");
    }

    async page(s) {
        await s.shot("pc-outside-before-load");
        await s.page.waitForTimeout(1000);
        await this.waiting(s);
        await this.load(s).click();
        const frame = this.frames(s).first();
        await frame.waitFor();
        const inner = await (await frame.elementHandle()).contentFrame();
        await s.until("the page in its frame", () =>
            inner.evaluate(() => document.body.innerText.includes("Soil map")),
        );
        const sandbox = await frame.getAttribute("sandbox");
        s.check(!sandbox?.includes("allow-same-origin"), `the frame has sandbox "${sandbox}"`);
        await s.page.waitForTimeout(500);
        await s.shot("pc-outside-after-load");
        s.check(
            this.holds(s, OutsideFileFlow.README, OutsideFileFlow.TEXT),
            "the file changed before any typing",
        );
        s.note("the page waits for Load, and the file is as it was");
    }

    async typed(s) {
        // The heading, because the middle of the text has a link and a page.
        await s.editor().locator(".cm-line").first().click();
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.type(OutsideFileFlow.TYPED);
        const wanted = OutsideFileFlow.TEXT + OutsideFileFlow.TYPED;
        await s.until("the typed line on the disk", () =>
            this.holds(s, OutsideFileFlow.README, wanted),
        );
        s.note("a typed line is saved, and the rest of the file is the same");
    }

    async second(s) {
        await this.press(s, s.file("soil", OutsideFileFlow.CHANGELOG));
        await s.until(
            "the second tab",
            async () =>
                (await s.tabs().count()) === 2 &&
                (await this.chosen(s).innerText()).includes("CHANGELOG"),
        );
        await s.titled("CHANGELOG");
        s.check(s.page.context().pages().length === 1, "a second window");
        s.note("a second start gives a second tab in the same window");
    }

    async changed(s) {
        await s.editor().waitFor();
        s.write("soil", OutsideFileFlow.CHANGELOG, OutsideFileFlow.CHANGED);
        await s.until("the text of the other program", async () =>
            (await s.editor().innerText()).includes("A second probe"),
        );
        await s.page.waitForTimeout(1500);
        s.check(
            this.holds(s, OutsideFileFlow.CHANGELOG, OutsideFileFlow.CHANGED),
            "Folium wrote over the change of another program",
        );
        s.note("a change of another program shows, and Folium writes nothing");
    }

    async linked(s) {
        await this.tab(s, "README");
        await s.editor().locator(".cm-link").filter({ hasText: "Water plan" }).click();
        await s.titled("Water plan");
        await s.until("the text of the note", async () =>
            (await s.editor().innerText()).includes("Mint on Monday."),
        );
        const outside = await this.shown(s).getByText("Not in a notebook").count();
        s.check(outside === 0, "the note of the notebook opened as an outside file");
        await s.page.getByRole("button", { name: "Back", exact: true }).click();
        await this.readme(s);
        s.note("a [[name]] opens the note of the notebook");
    }

    async restarted(s) {
        await s.restart();
        await s.size(OutsideFileFlow.SIZE);
        await s.until("the two tabs", async () => (await s.tabs().count()) === 2);
        await this.tab(s, "README");
        await this.readme(s);
        await this.waiting(s);
        s.note("after a restart the tab is there again, and the page waits again");
    }

    async gone(s) {
        fs.rmSync(s.file("soil", OutsideFileFlow.CHANGELOG));
        await this.tab(s, "CHANGELOG");
        await this.shown(s).getByText("CHANGELOG is gone", { exact: true }).waitFor();
        await s.page.waitForTimeout(1500);
        s.check(
            !fs.existsSync(s.file("soil", OutsideFileFlow.CHANGELOG)),
            "a file was made for the one that is gone",
        );
        s.note("a deleted file: the tab says that it is gone, and no file is made");
    }

    // Git leaves out empty folders, so the folders are read too.
    clean(s, root) {
        const status = this.git(s, root, "status", "--porcelain", "--untracked-files=all");
        const lines = status.split("\n").filter(Boolean).sort();
        const wanted = [" D CHANGELOG.md", " M docs/README.md"];
        s.check(lines.join("|") === wanted.join("|"), `git status: ${lines.join("|")}`);
        const entries = fs
            .readdirSync(root, { recursive: true })
            .map((entry) => entry.replaceAll("\\", "/"))
            .filter((entry) => entry !== ".git" && !entry.startsWith(".git/"))
            .sort();
        const left = ["docs", OutsideFileFlow.README, OutsideFileFlow.MAP].sort();
        s.check(entries.join("|") === left.join("|"), `the repo holds: ${entries.join(", ")}`);
        s.note("git names only the typed file, and no new file or folder is in the repo");
    }

    // The folder dialog and the page of Windows would open on the desktop, so no button is pressed.
    async settings(s) {
        await s.size([1440, 900]);
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        const title = this.shown(s).getByText("Trusted folders", { exact: true });
        await title.waitFor();
        await this.shown(s).getByText("Markdown files", { exact: true }).waitFor();
        await this.shown(s)
            .getByText("Open .md files with Folium, also outside a notebook", { exact: true })
            .waitFor();
        await this.shown(s).getByRole("button", { name: "Choose in Windows..." }).waitFor();
        await this.shown(s).getByRole("button", { name: "Add folder..." }).waitFor();
        // In the middle, so that the name of the person, at the top, is out of view.
        await title.evaluate((element) => element.scrollIntoView({ block: "center" }));
        await s.page.waitForTimeout(400);
        await s.shot("pc-outside-settings");
        s.note("the settings of this device have the two rows");
    }

    // The next flow finds the app as usual: started with no file, no tab, no notebook of this one.
    async leave(s, id) {
        try {
            await s.stop();
            await s.start();
            await s.reset();
            if (id) await s.app.invoke("remove_repo", { repo_id: id });
            await s.page.waitForTimeout(1200);
            await s.reload();
        } catch (error) {
            s.note(`not cleaned up: ${error.message.split("\n")[0]}`);
        }
        delete s.repos.soil;
        delete s.repos.Garden;
    }
}
