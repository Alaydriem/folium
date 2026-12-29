import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { App } from "./App.mjs";
import { Paths } from "./Paths.mjs";
import { Screen } from "./Screen.mjs";

// What the flows share: the app, the folders of made-up notes and the ways to drive the page.
export class Session {
    constructor() {
        this.run = path.join(Paths.work, "run");
        this.shots = path.resolve(process.env.FOLIUM_E2E_SHOTS ?? path.join(Paths.work, "shots"));
        this.app = null;
        this.repos = {};
        this.notes = [];
    }

    get page() {
        return this.app.page;
    }

    // Empties the folders of this run and the data that the app keeps for the e2e identifier.
    clear() {
        for (const folder of [this.run, Paths.data, Paths.local]) {
            if (!folder.endsWith("run") && !folder.endsWith(Paths.IDENTIFIER)) {
                throw new Error("not a folder of this suite");
            }
            fs.rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
        }
        fs.mkdirSync(this.run, { recursive: true });
        fs.mkdirSync(this.shots, { recursive: true });
    }

    async start(args) {
        this.app = new App();
        await this.app.start(args);
        await this.page.waitForSelector("main.main");
    }

    async stop() {
        await this.app?.stop();
    }

    async restart() {
        await this.page.waitForTimeout(1200);
        await this.stop();
        await this.start();
    }

    note(text) {
        this.notes.push(text);
    }

    sleep(ms) {
        return new Promise((done) => setTimeout(done, ms));
    }

    async until(what, check, timeout = 10000) {
        const end = Date.now() + timeout;
        let last = "";
        for (;;) {
            try {
                const found = await check();
                if (found) return found;
            } catch (error) {
                last = `: ${error.message.split("\n")[0]}`;
            }
            if (Date.now() > end) throw new Error(`not seen: ${what}${last}`);
            await this.sleep(100);
        }
    }

    check(holds, what) {
        if (!holds) throw new Error(what);
    }

    folder(name) {
        return path.join(this.run, name);
    }

    file(repo, relative) {
        return path.join(this.repos[repo].root, relative);
    }

    read(repo, relative) {
        const file = this.file(repo, relative);
        return fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    }

    write(repo, relative, content) {
        const file = this.file(repo, relative);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, content);
    }

    // A copy of the made-up sample repo.
    sample(name) {
        const root = this.folder(name);
        const make = path.join(Paths.client, "e2e/sample/make.mjs");
        const done = spawnSync(process.execPath, [make, root]);
        if (done.status !== 0) throw new Error("the sample was not made");
        // A folder joins the list only as a git repo. The app makes the commits.
        if (spawnSync("git", ["init", "--initial-branch=main", root]).status !== 0) {
            throw new Error("no git repo for the sample");
        }
        return root;
    }

    async addRepo(root) {
        const repo = await this.app.invoke("add_repo", { request: { kind: "Open", root } });
        this.repos[repo.name] = repo;
        // A notebook with no address keeps versions from the start. Most flows want no commits.
        await this.syncOn(repo.name, false);
        await this.until("the end of its first version", async () => {
            const state = await this.app.invoke("get_sync_state", { repo_id: repo.id });
            return state.kind !== "Running";
        });
        await this.reload();
        return repo;
    }

    async reload() {
        await this.page.reload();
        await this.page.waitForFunction(() => window.__TAURI_INTERNALS__?.invoke);
        await this.page.waitForSelector('nav[aria-label="Sidebar"], main.main');
        await this.page.waitForTimeout(400);
    }

    // The window as if it had this size; `null` gives its own size back. The pixel ratio stays
    // that of the screen, because a frame of an artifact does not follow an emulated one.
    async size(size) {
        this.metrics ??= new WeakMap();
        let cdp = this.metrics.get(this.page);
        if (!cdp) {
            if (!size) return;
            cdp = await this.page.context().newCDPSession(this.page);
            this.metrics.set(this.page, cdp);
        }
        if (!size) return cdp.send("Emulation.clearDeviceMetricsOverride");
        const deviceScaleFactor = await this.page.evaluate(() => devicePixelRatio);
        await cdp.send("Emulation.setDeviceMetricsOverride", {
            width: size[0],
            height: size[1],
            deviceScaleFactor,
            mobile: false,
        });
    }

    // The tabs of the window. The panel of a note has tabs of its own.
    tabs() {
        return this.page.locator('.strip [role="tab"]');
    }

    // No menu, no question and no tab is left over from the flow before.
    async reset() {
        await this.size(null);
        await this.page.keyboard.press("Escape");
        await this.page.keyboard.press("Escape");
        const tabs = this.tabs();
        for (let tries = 0; tries < 30 && (await tabs.count()) > 0; tries++) {
            await this.page.keyboard.press("Control+w");
            await this.page.waitForTimeout(100);
        }
    }

    // Takes a notebook out of the views, or puts it back. Nothing when it is so already.
    async notebook(name, shown) {
        const label = `${shown ? "Show" : "Hide"} ${name}`;
        const eye = this.sidebar().getByRole("button", { name: label, exact: true });
        if (await eye.count()) await eye.click();
    }

    // Every notebook is in the views again, whatever a flow before this one left hidden.
    async showAll() {
        const rows = this.sidebar().locator("[data-notebook]");
        await rows.first().waitFor();
        const hidden = this.sidebar().getByRole("button", { name: /^Show / });
        for (let tries = 0; tries < 20 && (await hidden.count()) > 0; tries++) {
            await hidden.first().click();
        }
    }

    async syncOn(name, on) {
        const repo = (await this.app.invoke("list_repos")).find((one) => one.name === name);
        await this.app.invoke("update_repo", {
            repo_id: repo.id,
            name,
            settings: { ...repo.settings, sync_on: on },
        });
    }

    // Before the server of a notebook goes. One that cannot reach its server takes the sync
    // line of the sidebar for itself, and the line then opens its tab for the flows that follow.
    async leaveServer(name) {
        const repo = this.repos[name];
        if (!repo) return;
        await this.until(
            `the end of the sync of ${name}`,
            async () => {
                const state = await this.app.invoke("get_sync_state", { repo_id: repo.id });
                return state.kind !== "Running";
            },
            30000,
        );
        await this.syncOn(name, false);
    }

    sidebar() {
        return this.page.getByRole("navigation", { name: "Sidebar" });
    }

    // The notebook is shown, it is the only open one, so that there is one file tree, and it
    // is the one used last.
    async useRepo(name) {
        const side = this.sidebar();
        const row = side.getByRole("group", { name, exact: true }).locator("[data-notebook]");
        const open = side.locator('[data-notebook][aria-expanded="true"]');
        await this.until(`repo ${name}`, async () => {
            await row.waitFor({ timeout: 2000 });
            const show = side.getByRole("button", { name: `Show ${name}`, exact: true });
            if (await show.count()) await show.click();
            const id = await row.getAttribute("data-notebook");
            const ids = await open.evaluateAll((list) => list.map((one) => one.dataset.notebook));
            for (const other of ids.filter((one) => one !== id)) {
                await side.locator(`[data-notebook="${other}"]`).click();
            }
            // A click on the row is what makes it the one used last.
            if (ids.includes(id)) await row.click();
            await row.click();
            return (
                (await row.getAttribute("aria-expanded")) === "true" && (await open.count()) === 1
            );
        });
    }

    async view(name) {
        await this.sidebar().getByRole("group", { name: "Show" }).getByText(name).click();
    }

    // Only the rows in view are drawn, so a row that is not there is scrolled to from the top.
    async drawn(tree, relative) {
        const row = tree.locator(`[data-path="${relative}"]`);
        for (let at = 0; at < 60 && (await row.count()) === 0; at++) {
            await tree.evaluate((el, y) => {
                // In the list of notebooks the list scrolls, not the tree.
                let box = el;
                while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
                    box = box.parentElement;
                }
                if (box) box.scrollTop = y;
            }, at * 200);
            await this.page.waitForTimeout(80);
        }
        await row.waitFor();
        return row;
    }

    // Opens the folders above the entry and gives its row in the file tree.
    async row(relative) {
        const tree = this.page.getByRole("tree", { name: "Files" });
        await tree.waitFor();
        const parts = relative.split("/");
        for (let depth = 1; depth < parts.length; depth++) {
            const folder = await this.drawn(tree, parts.slice(0, depth).join("/"));
            if ((await folder.getAttribute("aria-expanded")) !== "true") await folder.click();
        }
        return this.drawn(tree, relative);
    }

    editor() {
        return this.page.locator(".cm-content:visible").first();
    }

    async openNote(repo, relative) {
        await this.useRepo(repo);
        await (await this.row(relative)).click();
        const name = relative.split("/").pop().replace(/\.md$/, "");
        await this.titled(name);
        await this.editor().waitFor();
        await this.page.waitForTimeout(300);
    }

    async titled(name) {
        const screen = new Screen(this);
        await this.until(`the note ${name}`, async () => (await screen.title()) === name);
    }

    async menu(row, item) {
        await row.click({ button: "right" });
        await this.page.getByRole("menuitem", { name: item }).click();
    }

    dialog() {
        return this.page.locator('[role="dialog"], [role="alertdialog"]').last();
    }

    async answer(button) {
        await this.dialog().getByRole("button", { name: button, exact: true }).click();
    }

    async shot(name) {
        await this.page.screenshot({ path: path.join(this.shots, `${name}.png`) });
    }
}
