import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Paths } from "../../lib/Paths.mjs";
import { GitServer } from "../GitServer.mjs";

// A backup and a restore by Android itself, with the transport that keeps the data on the
// emulator. The emulator must give root, so that the files of the backup can be read, so this flow
// runs only when it is asked for by name.
export class BackupFlow {
    name = "android backup";
    asked = true;
    limit = 10 * 60_000;

    static TRANSPORT = "com.android.localtransport/.LocalTransport";
    static STORE = "/data/data/com.android.localtransport/files";
    static LOGIN = ["garden-login", "made-up-secret"];
    static DEVICE = "Pocket-42-phone";
    static BRANCH = "plot-2027";
    static FIRST = "Garden journal";
    static SECOND = "Bean rows";
    static ARTIFACTS = ["Frost dates", "Seed chart", "Slug patrol"];

    async run(w) {
        const beans = new GitServer(path.join(w.folder, "beans"));
        await beans.start();
        this.out = path.join(Paths.work, "phone-shots", "android-backup");
        fs.rmSync(this.out, { recursive: true, force: true });
        fs.mkdirSync(this.out, { recursive: true });
        let former = null;
        try {
            const release = w.phone.shell("getprop", "ro.build.version.release").trim();
            const sdk = w.phone.shell("getprop", "ro.build.version.sdk").trim();
            w.say(`emulator: Android ${release}, API ${sdk}`);
            await this.garden(w, beans);
            former = this.transport(w);
            await this.back(w);
            this.list(w);
            await this.restore(w);
            const page = await this.waiting(w);
            await this.download(w, page);
            await this.settings(w, page);
            await this.message(w, page);
            w.sound();
        } finally {
            if (former) this.putBack(w, former);
            await beans.stop();
        }
    }

    // Two repos: the first with a login in its address, the second with a color and a branch of
    // its own and sync off.
    async garden(w, beans) {
        for (const name of BackupFlow.ARTIFACTS) {
            beans.write(
                `${name}.html`,
                `<!doctype html><title>${name}</title><body style="background:#2f6b3c;color:#eee;font:64px sans-serif"><h1>${name}</h1>`,
            );
        }
        const created = ["--git-dir", beans.bare, "branch", BackupFlow.BRANCH, "main"];
        w.check(spawnSync("git", created).status === 0, "no second branch on the server");

        const page = await w.phone.page();
        await page.invoke("set_app_settings", {
            settings: {
                ...(await page.invoke("get_app_settings")),
                device_name: BackupFlow.DEVICE,
            },
        });
        const second = await page.invoke("add_repo", {
            request: { kind: "Clone", url: beans.url, root: null, token: GitServer.TOKEN },
        });
        await page.invoke("update_repo", {
            repo_id: second.id,
            name: BackupFlow.SECOND,
            settings: {
                ...second.settings,
                color: "Orange",
                sync_branch: BackupFlow.BRANCH,
                sync_on: false,
            },
        });

        // The login goes into the git config itself, as a person with a terminal writes it.
        const config = `${w.repo.root}/.git/config`;
        const login = BackupFlow.LOGIN.join(":");
        const script = `'s#https://#https://${login}@#'`;
        w.phone.shell("run-as", w.phone.package, "sed", "-i", script, config);
        const written = w.phone.shell("run-as", w.phone.package, "cat", config);
        w.check(written.includes(`${login}@10.0.2.2`), "the address has no login");
        // A change of the repo writes the file of the backup again.
        const all = await page.invoke("list_repos");
        const first = all.find(({ id }) => id === w.repo.id);
        await page.invoke("update_repo", {
            repo_id: first.id,
            name: BackupFlow.FIRST,
            settings: first.settings,
        });
        this.second = second.id;
        w.say(
            `two repos: "${BackupFlow.FIRST}" with a login in its address, "${BackupFlow.SECOND}"`,
        );
    }

    transport(w) {
        const enabled = w.phone.shell("bmgr", "enabled").includes("currently enabled");
        const listed = w.phone.shell("bmgr", "list", "transports");
        const current = listed.match(/^\s*\* (\S+)/m)?.[1];
        w.phone.shell("bmgr", "enable", "true");
        w.phone.shell("bmgr", "transport", BackupFlow.TRANSPORT);
        w.say(`backup was ${enabled ? "on" : "off"}, transport ${current}`);
        return { enabled, current };
    }

    putBack(w, { enabled, current }) {
        w.phone.tryAdb("shell", "bmgr", "wipe", BackupFlow.TRANSPORT, w.phone.package);
        if (current) w.phone.tryAdb("shell", "bmgr", "transport", current);
        w.phone.tryAdb("shell", "bmgr", "enable", String(enabled));
        w.say(`backup is ${enabled ? "on" : "off"} again, transport ${current}`);
    }

    async back(w) {
        w.phone.leavePage();
        const said = w.phone.shell("bmgr", "backupnow", w.phone.package);
        for (const line of said.trim().split("\n")) w.say(`bmgr: ${line.trim()}`);
        w.check(/with result: Success/.test(said), "the backup did not succeed");
    }

    // Reads what the transport keeps, as root, and searches it.
    list(w) {
        const rooted = w.phone.adb("root");
        w.check(!rooted.includes("cannot run as root"), "this emulator gives no root");
        try {
            w.phone.adb("wait-for-device");
            const found = w.phone
                .shell("find", BackupFlow.STORE, "-type", "f", "-name", w.phone.package)
                .trim()
                .split("\n")
                .filter((file) => file.includes("_full"));
            w.check(found.length === 1, `the transport keeps ${found.length} backups`);
            const read = spawnSync("adb", ["-s", w.phone.serial, "exec-out", "cat", found[0]], {
                maxBuffer: 64 * 1024 * 1024,
            });
            w.check(read.status === 0, "the backup was not read");
            this.search(w, found[0], read.stdout);
        } finally {
            w.phone.adb("unroot");
            w.phone.adb("wait-for-device");
        }
    }

    search(w, file, bytes) {
        fs.writeFileSync(path.join(this.out, "backup.tar"), bytes);
        const tar = (...args) => {
            const done = spawnSync("tar", args, { cwd: this.out, encoding: "utf8" });
            w.check(done.status === 0, `tar ${args[0]}: ${done.stderr}`);
            return done.stdout;
        };
        const entries = tar("-tf", "backup.tar").trim().split(/\r?\n/);
        w.say(`files of the backup, read from the transport (${file}): ${entries.join(", ")}`);
        const files = entries.filter((entry) => !entry.endsWith("/_manifest"));
        w.check(
            files.length === 1 && files[0].endsWith("/backup/folium.json"),
            `the backup holds ${files}`,
        );
        fs.mkdirSync(path.join(this.out, "read"));
        tar("-xf", "backup.tar", "-C", "read");
        const text = fs.readFileSync(path.join(this.out, "read", files[0]), "utf8");
        w.say(`the file: ${JSON.stringify(JSON.parse(text))}`);
        const whole = bytes.toString("latin1");
        const words = [
            ...BackupFlow.LOGIN,
            GitServer.TOKEN,
            "token",
            BackupFlow.DEVICE,
            "Beds",
            "Seeds",
            ...BackupFlow.ARTIFACTS,
        ];
        for (const word of words) {
            const found = whole.toLowerCase().includes(word.toLowerCase());
            w.check(!found, `the backup holds "${word}"`);
        }
        w.say(`not in the whole backup: ${words.join(", ")}`);
    }

    async restore(w) {
        w.phone.clear();
        const sets = w.phone.shell("bmgr", "list", "sets");
        const token = sets.match(/^\s*([0-9a-f]+)\s*:/m)?.[1];
        w.check(token, `no backup set: ${sets}`);
        const said = w.phone.shell("bmgr", "restore", token, w.phone.package);
        for (const line of said.trim().split("\n")) w.say(`bmgr: ${line.trim()}`);
        w.check(/restoreFinished: 0\b/.test(said), "the restore did not succeed");
        const listed = w.phone.shell(
            "run-as",
            w.phone.package,
            "find",
            ".",
            "-name",
            "folium.json",
            "-o",
            "-name",
            "repos.json",
            "-o",
            "-name",
            "settings.json",
        );
        const restored = listed.trim().split("\n");
        w.check(
            restored.length === 1 && restored[0].endsWith("backup/folium.json"),
            `after the restore: ${restored}`,
        );
        w.say(`after pm clear and the restore: ${restored[0]}`);
    }

    async waiting(w) {
        w.phone.open();
        const page = await w.phone.page();
        await page.until("Your notebooks", async () =>
            (await page.text()).includes("Your notebooks"),
        );
        const waiting = await page.invoke("list_waiting_repos");
        const shown = waiting.map(({ name, color }) => `${name} ${color}`).sort();
        w.check(
            shown.join() === `${BackupFlow.SECOND} Orange,${BackupFlow.FIRST} Purple`,
            `waiting: ${shown}`,
        );
        const first = waiting.find(({ name }) => name === BackupFlow.FIRST);
        w.check(!first.address.includes("@"), "the address holds a login");
        w.say(`waiting after the restore: ${shown.join(", ")}; address ${first.address}`);
        const settings = await page.invoke("get_app_settings");
        w.check(settings.author_name === "Made Up", "the name of git did not come back");
        await w.sleep(1000);
        await this.shoot(page, "list-before");
        return page;
    }

    async download(w, page) {
        await this.inRow(page, BackupFlow.SECOND, "Download");
        await page.until("the token field", () =>
            page.evaluate(() => {
                const input = document.querySelector('li input[aria-label="Access token"]');
                input?.focus();
                return !!input && document.activeElement === input;
            }),
        );
        await page.send("Input.insertText", { text: GitServer.TOKEN });
        await w.sleep(500);
        await this.inRow(page, BackupFlow.SECOND, "Download");
        await page.until(
            "On this phone",
            async () => (await page.text()).includes("On this phone"),
            60_000,
        );
        const all = await page.invoke("list_repos");
        const repo = all.find(({ id }) => id === this.second);
        w.check(repo, "the downloaded repo does not have its id");
        const { color, sync_branch, sync_on } = repo.settings;
        const seen = `color ${color}, sync ${sync_on ? "on" : "off"}`;
        w.check(color === "Orange" && !sync_on, seen);
        // A repo with sync off names no branch to sync. The branch is the one checked out.
        w.say(`branch to sync in the settings: ${sync_branch}`);
        const head = w.phone.shell("run-as", w.phone.package, "cat", `${repo.root}/.git/HEAD`);
        w.check(head.trim() === `ref: refs/heads/${BackupFlow.BRANCH}`, head);
        w.say(`downloaded "${repo.name}": ${seen}, HEAD ${head.trim()}`);
        await w.sleep(1000);
        w.check(!(await page.text()).includes("Show a notification"), "a question lies on top");
        await this.shoot(page, "list");
    }

    async settings(w, page) {
        await page.press("Open Folium");
        await page.press("Files");
        await page.press("Settings");
        await page.until("the waiting row in Settings", () =>
            page.evaluate((name) => {
                const rows = [...document.querySelectorAll("li")];
                const row = rows.find(
                    (one) =>
                        one.checkVisibility() &&
                        one.innerText.includes(name) &&
                        one.innerText.includes("Not on this phone yet"),
                );
                row?.scrollIntoView({ block: "center" });
                return !!row;
            }, BackupFlow.FIRST),
        );
        await w.sleep(1000);
        await this.shoot(page, "settings");
        w.say(`"${BackupFlow.FIRST}" waits in Settings`);
    }

    // A file is deleted, which shows a message with Undo, and another card is selected while the
    // message is there.
    async message(w, page) {
        const [gone, picked] = BackupFlow.ARTIFACTS;
        await page.press("Back");
        await page.press("Artifacts");
        await this.menu(page, gone);
        await page.press("Delete");
        await w.sleep(500);
        await page.until("the question", () =>
            page.evaluate(() => {
                const dialog = document.querySelector('[role="alertdialog"]');
                const buttons = [...(dialog?.querySelectorAll("button") ?? [])];
                const yes = buttons.find((one) => one.innerText.includes("Delete"));
                yes?.click();
                return !!yes || !!document.querySelector(".folium-toast.is-on");
            }),
        );
        await page.until("the message", () =>
            page.evaluate(() => !!document.querySelector(".folium-toast.is-on button")),
        );
        await this.menu(page, picked);
        await page.press("Select");
        await page.until("the selection bar", () =>
            page.evaluate(() => !!document.querySelector('[data-bar="selection"]')),
        );
        await w.sleep(400);
        const places = await page.evaluate(() => {
            const toast = document.querySelector(".folium-toast.is-on");
            const bar = document.querySelector('[data-bar="selection"]');
            return (
                toast && {
                    words: toast.innerText.replaceAll("\n", " "),
                    toast: toast.getBoundingClientRect().toJSON(),
                    bar: bar.getBoundingClientRect().toJSON(),
                    height: window.innerHeight,
                }
            );
        });
        w.check(places, "the message went before the picture");
        w.picture("message");
        fs.copyFileSync(
            path.join(Paths.work, "phone-shots", "message.png"),
            path.join(this.out, "message.png"),
        );
        const { toast, bar, height, words } = places;
        const where =
            `message "${words}" ${Math.round(toast.top)} to ${Math.round(toast.bottom)}, ` +
            `selection bar ${Math.round(bar.top)} to ${Math.round(bar.bottom)}, ` +
            `window ${height}`;
        w.say(where);
        const apart = toast.bottom <= bar.top || toast.top >= bar.bottom;
        w.check(apart, `the message lies over the selection bar: ${where}`);
        // The bar of this phone stands at the top or at the bottom of the screen.
        if (bar.top > height / 2) w.check(toast.bottom <= bar.top, where);
    }

    async menu(page, name) {
        await page.until(`the card ${name}`, () =>
            page.evaluate((wanted) => {
                const card = document.querySelector(`[aria-label="${wanted}"]`);
                card?.scrollIntoView({ block: "nearest" });
                const box = card?.getBoundingClientRect();
                card?.dispatchEvent(
                    new MouseEvent("contextmenu", {
                        bubbles: true,
                        cancelable: true,
                        clientX: box.x + box.width / 2,
                        clientY: box.y + box.height / 2,
                    }),
                );
                return !!card;
            }, name),
        );
        await new Promise((done) => setTimeout(done, 800));
    }

    async inRow(page, name, words) {
        await page.until(`${words} in the row ${name}`, () =>
            page.evaluate(
                (wanted, label) => {
                    const rows = [...document.querySelectorAll("li")];
                    const row = rows.find((one) => one.innerText.includes(wanted));
                    const buttons = [...(row?.querySelectorAll("button") ?? [])];
                    const button = buttons.find((one) => one.innerText.trim() === label);
                    button?.click();
                    return !!button;
                },
                name,
                words,
            ),
        );
    }

    async shoot(page, name) {
        const { data } = await page.send("Page.captureScreenshot", { format: "png" });
        fs.writeFileSync(path.join(this.out, `${name}.png`), Buffer.from(data, "base64"));
    }
}
