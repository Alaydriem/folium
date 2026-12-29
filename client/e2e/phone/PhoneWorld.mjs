import fs from "node:fs";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";
import { GitServer } from "./GitServer.mjs";

// What each flow starts with: Folium with no data, and one made-up repo that syncs.
export class PhoneWorld {
    // What a proof needs of the log of the system.
    static TOLD = /FoliumSync|same folders|a job of the system|FATAL|Fatal signal|panicked/;

    constructor(phone, name) {
        this.phone = phone;
        this.folder = path.join(Paths.work, "phone-run", name.replaceAll(" ", "-"));
        this.server = null;
        this.repo = null;
        // A flow that begins at the first start gets no clone.
        this.empty = false;
        // The answer to the question about notifications.
        this.notices = "Not now";
        // A flow that passed its limit still runs. Its next wait ends it.
        this.over = false;
        this.lines = [];
    }

    say(line) {
        this.lines.push(`${new Date().toISOString()} ${line}`);
        console.log(`      ${line}`);
    }

    check(holds, what) {
        if (!holds) throw new Error(what);
    }

    async sleep(ms) {
        await new Promise((done) => setTimeout(done, ms));
        this.check(!this.over, "the flow is over");
    }

    async until(what, check, timeout = 30_000) {
        const end = Date.now() + timeout;
        for (;;) {
            const found = await check();
            if (found) return found;
            if (Date.now() > end) throw new Error(`not seen: ${what}`);
            await this.sleep(250);
        }
    }

    async start() {
        fs.rmSync(this.folder, { recursive: true, force: true });
        this.server = new GitServer(this.folder);
        await this.server.start();
        this.phone.network(true);
        this.phone.unlock();
        // A drag of the flow before can leave the notifications open over the app.
        this.phone.shell("cmd", "statusbar", "collapse");
        this.phone.clear();
        this.phone.clearLog();
        this.phone.open();
        if (!this.empty) await this.clone();
    }

    async stop() {
        this.over = true;
        this.phone.leavePage();
        this.phone.network(true);
        await this.server?.stop();
    }

    // The clone needs the network of the emulator, which comes back some seconds after a flow
    // that turned it off.
    async clone() {
        const page = await this.phone.page();
        await page.invoke("set_app_settings", {
            settings: {
                ...(await page.invoke("get_app_settings")),
                author_name: "Made Up",
                author_email: "made-up@example.invalid",
            },
        });
        const request = {
            kind: "Clone",
            url: this.server.url,
            root: null,
            token: GitServer.TOKEN,
        };
        let last = "";
        this.repo = await this.until(
            "the clone",
            () => page.invoke("add_repo", { request }).catch((e) => void (last = e.message)),
            60_000,
        ).catch((e) => {
            throw new Error(`${e.message}: ${last}`);
        });
        await page.invoke("update_repo", {
            repo_id: this.repo.id,
            name: this.repo.name,
            settings: { ...this.repo.settings, sync_on: true },
        });
        await page.press(this.notices);
        await this.synced();
    }

    async state() {
        return (await this.phone.page()).invoke("get_sync_state", { repo_id: this.repo.id });
    }

    synced() {
        return this.until("a sync that ended", async () => {
            const state = await this.state();
            return state.kind === "Idle" && state.at_ms !== null;
        });
    }

    // Opens the note and writes a line at its end. The editor still has the text when this ends.
    async edit(name, line) {
        const page = await this.phone.page();
        // Folium opens again with the note that was open.
        if (!(await page.editing())) await this.file(name);
        await page.type(`\n${line}`);
        await page.until("the line in the editor", async () => (await page.text()).includes(line));
    }

    // Taps a file of the first notebook, which the first page leads to.
    async file(name) {
        const page = await this.phone.page();
        await page.until(`the file ${name}`, () =>
            page.evaluate((wanted) => {
                const found = [...document.querySelectorAll("[data-path]")].find(
                    (one) => one.checkVisibility() && one.innerText.includes(wanted),
                );
                if (found) found.click();
                else {
                    const first = document.querySelector("section.files [data-notebook]");
                    // A second tap would close it again while its files are read.
                    if (first?.getAttribute("aria-expanded") === "false") first.click();
                }
                return !!found;
            }, name),
        );
    }

    // The edit is on the server, and Folium was not opened for it. Gives the seconds.
    async arrives(line, timeout = 15_000) {
        const from = Date.now();
        const text = await this.until(
            `on the server: ${line}`,
            () => {
                const found = this.server.texts("Beds.md");
                return found?.includes(line) && found;
            },
            timeout,
        );
        const seconds = ((Date.now() - from) / 1000).toFixed(1);
        this.check(text.startsWith("# Beds\n\nBeans\n"), `the edit changed other lines: ${text}`);
        this.check(!this.phone.shown(), "Folium is on the screen");
        this.say(`arrived after ${seconds} s, with Folium not on the screen: ${line}`);
    }

    async endProcess() {
        await this.until("the end of the process", () => {
            this.phone.endProcess();
            return !this.phone.pid();
        });
        this.say("the process of Folium ended");
    }

    // Taps the notification of the repo, and waits for its Sync screen.
    async openNotice(name) {
        this.phone.shell("cmd", "statusbar", "expand-notifications");
        await this.sleep(1500);
        await this.tap(new RegExp(`^${name} is not syncing`));
        await this.until("Folium on the screen", () => this.phone.shown());
        const page = await this.phone.page();
        await page.until("the Sync screen", async () => /sync now/i.test(await page.text()));
        return page;
    }

    sound() {
        const log = this.phone.log();
        for (const bad of ["FATAL", "Fatal signal", "panicked at", "same folders: false"]) {
            this.check(!log.includes(bad), `in the log: ${bad}`);
        }
        this.say("no FATAL and no panic");
    }

    picture(name) {
        const folder = path.join(Paths.work, "phone-shots");
        fs.mkdirSync(folder, { recursive: true });
        this.phone.picture(path.join(folder, `${name}.png`));
        this.say(`picture: ${name}.png`);
    }

    async rename(name) {
        const page = await this.phone.page();
        // Folium wrote the branch into the settings when sync went on.
        const all = await page.invoke("list_repos");
        const { settings } = all.find(({ id }) => id === this.repo.id);
        this.check(settings.sync_branch, "the repo has no branch to sync");
        await page.invoke("update_repo", { repo_id: this.repo.id, name, settings });
        await this.synced();
    }

    // Taps what an Android screen shows.
    async tap(words) {
        this.phone.tap(await this.until(`on the screen: ${words}`, () => this.phone.find(words)));
    }

    // Keeps what this flow saw, for the proof.
    keep(file) {
        const out = path.join(Paths.work, "phone-shots");
        fs.mkdirSync(out, { recursive: true });
        const parts = ["# flow", ...this.lines, "# test server", ...(this.server?.log() ?? [])];
        const log = this.phone.log();
        const told = log.split("\n").filter((line) => PhoneWorld.TOLD.test(line));
        parts.push("# lines of logcat", ...told);
        fs.writeFileSync(path.join(out, `${file}.txt`), `${parts.join("\n")}\n`);
        fs.writeFileSync(path.join(out, `${file}.logcat.txt`), log);
        return path.join(out, `${file}.txt`);
    }
}
