import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";

// The window is closed and Folium goes on: changes still go out and come in, and Quit ends it.
export class BackgroundFlow {
    name = "close to the clock";

    // The words of the menu lines of the icon.
    static OPEN = "Open Folium";
    static SYNC = "Sync now";
    static QUIT = "Quit";

    constructor(sync) {
        this.sync = sync;
    }

    say(s, line) {
        this.lines.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
        s.note(line);
    }

    script(s, name, what, ...more) {
        const script = path.join(Paths.client, "e2e/lib", name);
        const args = ["-Id", String(s.app.child.pid), "-Do", what, ...more];
        const done = spawnSync("pwsh", ["-NoProfile", "-File", script, ...args], {
            encoding: "utf8",
        });
        if (done.status !== 0) throw new Error(`${name} ${what}: ${done.status}`);
        return done.stdout;
    }

    window(s, what = "look") {
        const said = this.script(s, "background.ps1", what);
        return what === "look" ? JSON.parse(said) : null;
    }

    // The words of the lines of the menu of the icon, which is not shown for it.
    menuLines(s) {
        return JSON.parse(this.script(s, "menu.ps1", "lines"));
    }

    // Chooses a line of the menu of the icon by its words, and no menu is shown.
    choose(s, words) {
        this.script(s, "menu.ps1", "choose", "-Words", words);
    }

    // The first line of the menu, once it is the wanted one.
    first(s, words) {
        return s.until(
            `the first menu line "${words}"`,
            () => this.menuLines(s)[0] === words,
            30000,
        );
    }

    look(s, what, holds) {
        return s.until(what, () => {
            const now = this.window(s);
            return holds(now) && now;
        });
    }

    git(folder, ...args) {
        const done = spawnSync("git", ["-C", folder, ...args], { encoding: "utf8" });
        if (done.status !== 0) throw new Error(`git ${args[0]}: ${done.stderr}`);
        return done.stdout;
    }

    alive(pid) {
        const done = spawnSync("tasklist", ["/FI", `PID eq ${pid}`, "/NH"], { encoding: "utf8" });
        return done.stdout.includes(String(pid));
    }

    ended(s) {
        const child = s.app.child;
        return s.until("the end of the process", () => child.exitCode !== null, 8000);
    }

    // What the page draws in one second.
    frames(s) {
        return s.page.evaluate(async () => {
            let count = 0;
            const next = () => requestAnimationFrame(() => (count++, next()));
            next();
            await new Promise((done) => setTimeout(done, 1000));
            return count;
        });
    }

    // What the page says of itself with no driver attached. A driver that is attached makes
    // each page say that it shows.
    async visibility(s) {
        await s.app.browser.close();
        s.app.browser = null;
        const list = await (await fetch(`http://127.0.0.1:${Paths.PORT}/json/list`)).json();
        const socket = new WebSocket(
            list.find((one) => one.url.includes("tauri.localhost")).webSocketDebuggerUrl,
        );
        await new Promise((done) => socket.addEventListener("open", done, { once: true }));
        const answer = new Promise((done) =>
            socket.addEventListener("message", (event) => done(JSON.parse(event.data)), {
                once: true,
            }),
        );
        socket.send(
            JSON.stringify({
                id: 1,
                method: "Runtime.evaluate",
                params: { expression: "document.visibilityState", returnByValue: true },
            }),
        );
        const value = (await answer).result.result.value;
        socket.close();
        await s.app.connect();
        return value;
    }

    picture(s, path) {
        return s.app.invoke("artifact_preview", { repo_id: s.repos.garden.id, path });
    }

    async hidden(s, after) {
        await this.look(s, `a hidden window after ${after}`, (now) => !now.visible);
        s.check(this.alive(s.app.child.pid), `the process ended after ${after}`);
    }

    async again(s) {
        await s.stop();
        await s.start();
        await s.page.waitForTimeout(1500);
    }

    async run(s) {
        this.lines = [];
        try {
            await this.steps(s);
        } finally {
            fs.writeFileSync(path.join(s.shots, "background.txt"), `${this.lines.join("\n")}\n`);
        }
    }

    async steps(s) {
        const remote = s.folder("clock.git");
        const made = spawnSync("git", ["init", "--bare", "--initial-branch=main", remote]);
        s.check(made.status === 0, "no bare repo");
        await s.app.invoke("set_app_settings", {
            settings: {
                ...(await s.app.invoke("get_app_settings")),
                author_name: "E2E",
                author_email: "e2e@example.invalid",
            },
        });
        await this.sync.clone(s, "kitchen", remote);
        const kitchen = s.repos.kitchen;
        await s.app.invoke("update_repo", {
            repo_id: kitchen.id,
            name: kitchen.name,
            settings: {
                ...(await s.app.invoke("list_repos")).find((one) => one.id === kitchen.id).settings,
                sync_idle_secs: 2,
            },
        });
        s.write("kitchen", "Shared.md", "Water on Monday.\n");
        for (let at = 0; at < 30; at++) s.write("kitchen", `Bulk/Seed ${at}.md`, `Seed ${at}.\n`);
        await s.page.waitForTimeout(800);
        const first = await this.sync.sync(s, "kitchen");
        s.check(first.kind === "Idle", `the first sync: ${JSON.stringify(first)}`);
        // The branch has the name that git on this computer gives.
        const branch = this.git(s.file("kitchen", ""), "branch", "--show-current").trim();
        this.git(remote, "symbolic-ref", "HEAD", `refs/heads/${branch}`);
        const other = s.folder("neighbor");
        this.git(s.run, "clone", remote, other);
        this.git(other, "config", "user.name", "Neighbor");
        this.git(other, "config", "user.email", "neighbor@example.invalid");

        // Two pages that no flow has pictured yet.
        const [one, two] = ["Seed list.html", "Frost dates.html"];
        for (const page of [one, two]) {
            s.write("garden", page, `<!doctype html><title>${page}</title><h1>Made up</h1>`);
        }
        await s.openNote("kitchen", "Shared.md");
        const before = await this.look(s, "the window that shows", (now) => now.visible);
        this.say(s, `at the start: place ${before.place}, in front ${before.front}`);
        s.check((await this.frames(s)) > 10, "a window that shows draws no frames");

        // The close button of the page, with a letter that is not saved yet.
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.type("Closing now.");
        await s.page.getByRole("button", { name: "Close window", exact: true }).click();
        // An earlier flow of the same run can have read the message already.
        const told = s.page.getByText("Folium stays open in the background", { exact: true });
        const unread = await told.waitFor({ timeout: 3000 }).then(
            () => true,
            () => false,
        );
        if (unread) {
            s.check(this.window(s).visible, "the window went before the message was read");
            await s.shot("background-message");
            await s.answer("Close the window");
            this.say(s, "first close: the message showed with the window still there");
        }
        await this.hidden(s, "the close button");
        const pid = s.app.child.pid;
        this.say(s, `closed with the close button: window hidden, process ${pid} runs`);
        s.check(s.read("kitchen", "Shared.md").includes("Closing now."), "the typed text");
        this.say(s, "the text typed just before the close is in the file");

        const drawn = await this.frames(s);
        const seen = await this.visibility(s);
        s.check(seen === "hidden" && drawn === 0, `hidden page: ${seen}, ${drawn} frames`);
        s.check((await this.picture(s, one)) === null, "a hidden window took a page picture");
        this.say(s, `hidden page is "${seen}", drew ${drawn} frames in 1 s, took no page picture`);

        // Out: a change in the folder by another program, which rests for 30 seconds.
        s.write("kitchen", "Harvest.md", "Beans on Sunday.\n");
        await s.until(
            "the change at the remote",
            () => this.git(remote, "ls-tree", "--name-only", branch).includes("Harvest.md"),
            60000,
        );
        this.say(s, "OUT  window closed: Harvest.md written in the folder is at the remote");

        // In: a change of another clone, fetched by "Sync now" of the icon.
        this.git(other, "pull");
        fs.writeFileSync(path.join(other, "Neighbor.md"), "Seeds to share.\n");
        this.git(other, "add", "-A");
        this.git(other, "commit", "-m", "from the neighbor");
        this.git(other, "push");
        s.check(s.read("kitchen", "Neighbor.md") === null, "the change came before it was asked");
        this.choose(s, BackgroundFlow.SYNC);
        await s.until("the change in the folder", () => s.read("kitchen", "Neighbor.md"), 30000);
        s.check(!this.window(s).visible, "Sync now showed the window");
        this.say(s, 'IN   window closed: a push of another clone arrived after "Sync now"');

        // Many deletions while hidden: the sync waits for the person.
        const head = () => this.git(remote, "rev-parse", branch).trim();
        await s.page.waitForTimeout(3000);
        const held = head();
        for (let at = 0; at < 25; at++) fs.rmSync(s.file("kitchen", `Bulk/Seed ${at}.md`));
        await s.page.waitForTimeout(800);
        this.choose(s, BackgroundFlow.SYNC);
        const state = () => s.app.invoke("get_sync_state", { repo_id: kitchen.id });
        const asked = await s.until(
            "the question about the deletions",
            async () => {
                const now = await state();
                return now.kind === "NeedsYou" && now;
            },
            30000,
        );
        await s.page.waitForTimeout(5000);
        s.check(asked.deletions && head() === held, "the remote changed with no answer");
        s.check(!this.window(s).visible, "the question showed the window");
        this.say(s, "25 deletions while hidden: state NeedsYou, remote unchanged, window hidden");

        // The icon says it, and its line shows the Sync screen of the repo.
        const stuck = `${kitchen.name} is not syncing`;
        await this.first(s, stuck);
        // Another page first, so that the Sync screen can only come from the line.
        this.choose(s, BackgroundFlow.OPEN);
        await this.look(s, "the window before the line", (look) => look.visible);
        await s.openNote("kitchen", "Shared.md");
        const keep = s.page.getByRole("button", { name: "Keep the files in this notebook" });
        s.check(!(await keep.isVisible()), "the Sync screen was there already");
        this.window(s, "close");
        await this.hidden(s, "a close before the line");
        this.choose(s, stuck);
        await this.look(s, "the window after the line", (look) => look.visible);
        await keep.waitFor({ timeout: 10000 });
        this.say(s, `first menu line "${stuck}": it showed the window on the Sync screen`);
        this.window(s, "close");
        await this.hidden(s, "a close after the line");

        await s.app.invoke("answer_deletions", { repo_id: kitchen.id, answer: "Keep" });
        await s.until("the files back", () => s.read("kitchen", "Bulk/Seed 0.md"), 30000);

        this.choose(s, BackgroundFlow.OPEN);
        let now = await this.look(s, "the window after Open Folium", (look) => look.visible);
        s.check(now.place === before.place, `place ${before.place} became ${now.place}`);
        s.check(!now.minimized && !now.maximized, "the window came back in another state");
        const shown = await this.visibility(s);
        s.check(shown === "visible", `the page stays ${shown}`);
        s.check((await this.frames(s)) > 10, "no frames after Open Folium");
        this.say(s, `Open Folium: same place ${now.place}, in front ${now.front}, page ${shown}`);
        const taken = await s.until("a picture", () => this.picture(s, two), 20000);
        this.say(s, `the window shows again: a page picture was taken (${taken.length} chars)`);
        await this.first(s, BackgroundFlow.OPEN);
        this.say(s, "after the answer and a sync the line is gone");

        // Maximized, closed as Alt+F4 does, and opened by a second start of Folium.
        await s.page.getByRole("button", { name: "Maximize", exact: true }).click();
        const big = await this.look(s, "a maximized window", (look) => look.maximized);
        this.window(s, "close");
        await this.hidden(s, "WM_CLOSE");
        const second = spawn(Paths.exe, [], { stdio: "ignore" });
        await s.until("the end of the second start", () => second.exitCode !== null, 15000);
        now = await this.look(s, "the window after a second start", (look) => look.visible);
        s.check(now.maximized && now.place === big.place, `after a second start ${now.place}`);
        this.say(
            s,
            `maximized, WM_CLOSE (Alt+F4, taskbar menu): no second message; second start ` +
                `(process ${second.pid} ended) shows it maximized, in front ${now.front}`,
        );
        // Maximized and then minimized, it comes back maximized.
        this.window(s, "taskbar");
        await this.look(s, "a minimized window", (look) => look.minimized);
        this.window(s, "close");
        await this.hidden(s, "a close while maximized and minimized");
        this.choose(s, BackgroundFlow.OPEN);
        await this.look(
            s,
            "the maximized window back",
            (look) => look.visible && !look.minimized && look.maximized && look.place === big.place,
        );
        this.say(s, "maximized, minimized, closed: opens maximized again");

        await s.page.getByRole("button", { name: "Maximize", exact: true }).click();
        const small = await this.look(s, "the window small again", (look) => !look.maximized);
        s.check(small.place === before.place, `place ${before.place} became ${small.place}`);

        // Minimized, then closed from the taskbar.
        this.window(s, "minimize");
        await this.look(s, "a minimized window", (look) => look.minimized);
        this.window(s, "close");
        await this.hidden(s, "a close while minimized");
        this.choose(s, BackgroundFlow.OPEN);
        now = await this.look(
            s,
            `the window at ${before.place} after a minimized close`,
            (look) => look.visible && !look.minimized && look.place === before.place,
        );
        this.say(s, `closed while minimized: opens not minimized, same place, front ${now.front}`);

        this.window(s, "twice");
        await this.hidden(s, "two quick closes");
        await s.page.waitForTimeout(1000);
        s.check(this.alive(pid), "two quick closes ended the process");
        this.say(s, "two WM_CLOSE at once: hidden once, the process runs");

        this.choose(s, BackgroundFlow.QUIT);
        await this.ended(s);
        s.check(!this.alive(pid), `process ${pid} is left after Quit`);
        this.say(s, `Quit: process ${pid} ended, tasklist has no such id`);

        await this.again(s);
        await this.setKeep(s, false);
        this.window(s, "close");
        await this.ended(s);
        this.say(s, `setting off: WM_CLOSE ends process ${s.app.child.pid}`);
        await this.again(s);
        await this.setKeep(s, true);
    }

    async setKeep(s, on) {
        await s.app.invoke("set_app_settings", {
            settings: { ...(await s.app.invoke("get_app_settings")), keep_running: on },
        });
    }
}
