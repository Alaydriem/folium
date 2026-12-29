import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Paths } from "../../lib/Paths.mjs";
import { Finger } from "./Finger.mjs";

// The one list of notebooks, folders and files under a real finger: it opens in place, a big
// folder opens short, the lines at the top close and go up, the handle moves fast, a sync leaves
// the list in place, and an artifact leads to its folder.
export class FilesFlow {
    name = "files";
    limit = 10 * 60_000;

    static PHOTOS = 214;
    static THINGS = ["Anvil", "Bench", "Chisel", "Clamp", "Lathe", "Mallet", "Oak", "Plane"];
    // A picture of one pixel.
    static PIXEL =
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

    async run(w) {
        await this.notebooks(w);
        w.phone.leavePage();
        w.phone.shell("am", "force-stop", w.phone.package);
        w.phone.open();
        await w.sleep(3000);
        const page = await w.phone.page();
        const finger = new Finger(w, page);
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await w.synced();
        await this.open(w, page, finger);
        await this.taps(w, page, finger);
        await this.handle(w, page, finger);
        await this.synced(w, page, finger);
        await this.flung(w, page, finger);
        await this.close(w, page, finger);
        await this.up(w, page, finger);
        await this.artifact(w, page, finger);
        w.sound();
    }

    // Runs a script as Folium, in the files of Folium.
    script(w, text) {
        const args = ["-s", w.phone.serial, "shell", "run-as", w.phone.package, "sh"];
        const done = spawnSync("adb", args, { input: text, encoding: "utf8" });
        w.check(done.status === 0 && !done.stderr, `script: ${done.stderr}`);
    }

    async notebooks(w) {
        const page = await w.phone.page();
        const named = async (id, name) => {
            const all = await page.invoke("list_repos");
            const { settings } = all.find((one) => one.id === id);
            await page.invoke("update_repo", { repo_id: id, name, settings });
        };
        await named(w.repo.id, "Workshop");
        for (const name of ["Recipes", "Garden"]) {
            const repo = await page.invoke("add_repo", { request: { kind: "New", root: null } });
            await page.invoke("create_note", { repo_id: repo.id, folder: null, name: "Welcome" });
            await named(repo.id, name);
        }
        const all = await page.invoke("list_repos");
        const { root } = all.find((one) => one.id === w.repo.id);
        const lines = [`cd '${root}'`, "rm Beds.md Seeds.md"];
        lines.push("mkdir -p Projects/Photos Projects/Shed/Drawings Projects/Shed/Proofs Tools");
        lines.push(`echo ${FilesFlow.PIXEL} | base64 -d > Projects/Shed/Proofs/Floor.png`);
        lines.push("cp Projects/Shed/Proofs/Floor.png Projects/Shed/Proofs/Roof.png");
        for (let at = 0; at < FilesFlow.PHOTOS; at++) {
            const thing = FilesFlow.THINGS[at % FilesFlow.THINGS.length];
            const name = `${thing} ${String(at + 1).padStart(3, "0")}.png`;
            lines.push(`cp Projects/Shed/Proofs/Floor.png 'Projects/Photos/${name}'`);
        }
        lines.push("echo '<h1>Wall plan</h1>' > 'Projects/Shed/Proofs/Wall plan.html'");
        for (const note of ["Cut list", "Drawings/Door", "Drawings/Roof", "Drawings/Side"]) {
            lines.push(`echo '# ${note}' > 'Projects/Shed/${note}.md'`);
        }
        for (const note of ["Saw", "Square", "Rasp", "Awl", "Brace"]) {
            lines.push(`echo '# ${note}' > 'Tools/${note}.md'`);
        }
        this.script(w, `${lines.join("\n")}\n`);
    }

    shoot(w, name) {
        const folder = process.env.FOLIUM_E2E_SHOTS ?? path.join(Paths.work, "phone-shots");
        fs.mkdirSync(folder, { recursive: true });
        w.phone.picture(path.join(folder, `${name}.png`));
        w.say(`picture: ${name}.png`);
    }

    // What the list shows now, with places in px of the page.
    look(page) {
        return page.evaluate(() => {
            const files = document.querySelector("section.files");
            const list = files.querySelector("[data-scroller]");
            const box = (one) => {
                if (!one) return null;
                const { left, right, top, bottom, width, height } = one.getBoundingClientRect();
                return { left, right, top, bottom, width, height };
            };
            const lines = files.querySelector("nav[aria-label=Path]")?.closest("section > div");
            const line = lines?.querySelector("button[aria-expanded]");
            const rows = [...files.querySelectorAll("[role=treeitem]")]
                .map((one) => ({
                    name: one.getAttribute("aria-label") ?? one.innerText.trim(),
                    selected: one.getAttribute("aria-selected") === "true",
                    ...box(one),
                }))
                .sort((a, b) => a.top - b.top);
            const cut = [...files.querySelectorAll("[role=treeitem], nav button, .words, h1")]
                .filter((one) => one.checkVisibility())
                .filter((one) => one.scrollHeight > one.clientHeight + 1)
                .map((one) => one.innerText.trim());
            return {
                scroll: list.scrollTop,
                most: list.scrollHeight - list.clientHeight,
                list: box(list),
                lines: box(lines),
                line: line?.innerText.replaceAll("\n", " ").trim() ?? null,
                rows,
                cut,
                handle: box(files.querySelector("[role=scrollbar]")),
                bar: box(document.querySelector("nav[aria-label=Folium]")),
                menu: !!document.querySelector("[role^=menuitem]"),
            };
        });
    }

    // The list stands still.
    async rest(w, page) {
        let last = "";
        return page.until("a list at rest", async () => {
            const now = await this.look(page);
            const key = `${now.scroll} ${now.rows.length} ${now.line}`;
            const same = key === last;
            last = key;
            await w.sleep(200);
            return same && now;
        });
    }

    // The rows that a finger can reach, between the lines and the bar.
    reach(seen) {
        const from = seen.lines?.bottom ?? seen.list.top;
        const to = seen.bar?.top ?? seen.list.bottom;
        return seen.rows.filter((row) => row.top >= from - 1 && row.bottom <= to + 1);
    }

    async swipe(w, page, finger, by) {
        await finger.drag([150, 500], [150, 500 - by], 250);
        return this.rest(w, page);
    }

    // Larger text makes higher rows, so a row can be under the bar until the list moves.
    async tapRow(w, page, finger, name) {
        for (let at = 0; at < 3 && !(await finger.control(name)); at++) {
            await this.swipe(w, page, finger, 200);
        }
        await finger.tap(name);
    }

    async open(w, page, finger) {
        const start = await this.rest(w, page);
        w.say(
            `window: list from ${start.list.top} to ${start.list.bottom} px, bar at ` +
                `${start.bar?.top}`,
        );
        // The first notebook of a device is open from the start.
        const closed = await page.evaluate(
            () => document.querySelector("section.files [data-notebook]").ariaExpanded === "false",
        );
        if (closed) await finger.tap("Workshop");
        await finger.tap("Projects");
        await finger.tap("Photos");
        const short = await this.rest(w, page);
        const photos = short.rows.filter((row) => /\d{3}\.png$/.test(row.name));
        w.check(
            photos.length === 6,
            `${photos.length} photos show: ${photos.map((row) => row.name)}`,
        );
        w.check(!short.handle, "a handle in a short list");
        w.say(`rows are ${photos[0].height} px; cut text: ${short.cut.join(", ") || "none"}`);
        w.say("Workshop, Projects and Photos open in place, with 6 files and one row for 208");
        this.shoot(w, "list");
        await this.tapRow(w, page, finger, "Show 208 more");
        const all = await this.rest(w, page);
        w.check(!all.rows.some((row) => /^Show \d+ more/.test(row.name)), "the row stays");
        w.say("Show 208 more shows all files");
    }

    // The row under the finger opens, and Back leads to the same place.
    async openAt(w, page, finger, row, x) {
        const before = await this.look(page);
        await finger.tapAt(x, (row.top + row.bottom) / 2);
        await page.until(`the screen of ${row.name}`, () =>
            page.evaluate(
                (name) =>
                    !document
                        .querySelector("section.files")
                        .checkVisibility({ visibilityProperty: true }) &&
                    document.body.innerText.includes(name),
                // The title of a file has no extension.
                row.name.replace(/\.png$/, ""),
            ),
        );
        await w.sleep(800);
        w.phone.back();
        await w.sleep(800);
        const after = await this.rest(w, page);
        const off = Math.abs(after.scroll - before.scroll);
        w.check(off < 2, `Back moved the list by ${off}`);
        w.say(`a tap on "${row.name}" opened that file, and Back left the list where it was`);
    }

    async taps(w, page, finger) {
        let seen;
        for (let at = 0; at < 4; at++) seen = await this.swipe(w, page, finger, 320);
        w.check(seen.lines, "no lines at the top");
        w.check(/^Photos \d+ of 214$/.test(seen.line), `the line says ${seen.line}`);
        const first = seen.rows.find((row) => row.bottom > seen.lines.bottom + 1);
        w.say(
            `scrolled: "${seen.line}", first row below the lines is ${first?.name}, lines end ` +
                `at ${seen.lines.bottom} px; cut text: ${seen.cut.join(", ") || "none"}`,
        );
        const rows = this.reach(seen);
        await this.openAt(w, page, finger, rows[Math.floor(rows.length / 2)], 150);
        await w.sleep(2000);
        const still = await this.look(page);
        w.check(!still.handle, "the handle stays");
        // At the right edge, where the handle was.
        await this.openAt(w, page, finger, this.reach(still).at(-1), still.list.right - 22);
    }

    // Takes the handle, which shows after a short swipe, and lets it go `to` px lower.
    async pull(w, page, finger, to) {
        await finger.drag([150, 500], [150, 470], 200);
        const { handle } = await this.look(page);
        w.check(handle, "no handle while the list scrolls");
        const x = handle.left + handle.width / 2;
        const y = handle.top + handle.height / 2;
        await finger.drag([x, y], [x, y + to], 500);
        return { handle, seen: await this.look(page) };
    }

    async handle(w, page, finger) {
        const { handle, seen } = await this.pull(w, page, finger, 1000);
        w.check(handle.width >= 44, `the handle takes ${handle.width} px`);
        w.check(seen.most - seen.scroll < 2, `a drag down left ${seen.most - seen.scroll} px`);
        const end = await this.rest(w, page);
        const last = end.rows.at(-1);
        w.check(last.bottom <= (end.bar?.top ?? end.list.bottom), "the last row is under the bar");
        w.say(
            `the handle takes ${handle.width} px, and a drag down reaches the end; the last ` +
                `row ends at ${last.bottom} px`,
        );
        this.shoot(w, "end");
        const back = await this.pull(w, page, finger, -1000);
        w.check(back.seen.scroll === 0, `a drag up stopped at ${back.seen.scroll}`);
        w.say("a drag up reaches the start of the list");
        await w.sleep(2000);
        const room = (await this.look(page)).list.height;
        await this.pull(w, page, finger, room * 0.3);
        this.shoot(w, "big");
    }

    count(seen) {
        return Number(seen.line?.match(/of (\d+)/)?.[1] ?? 0);
    }

    async synced(w, page, finger) {
        await w.sleep(2000);
        const before = await this.swipe(w, page, finger, 100);
        const row = this.reach(before)[0];
        w.server.write("Projects/Photos/Aaa new.png", "made up\n");
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await page.until("215 files", async () => this.count(await this.look(page)) === 215);
        const after = await this.rest(w, page);
        const now = after.rows.find((one) => one.name === row.name);
        const off = now ? Math.abs(now.top - row.top) : Infinity;
        w.check(off < 2, `a sync moved ${row.name} by ${off} px`);
        w.say(`a sync brought a file above "${row.name}", which stayed where it was`);
    }

    // Notes the place of the list and the count of the line at each frame of the page.
    record(page) {
        return page.evaluate(() => {
            const list = document.querySelector("[data-scroller]");
            const frames = (window.foliumFrames = []);
            const next = () => {
                if (window.foliumFrames !== frames) return;
                const line = document.querySelector("button[aria-label^='Close ']");
                const count = Number(line?.innerText.match(/of (\d+)/)?.[1] ?? 0);
                frames.push([list.scrollTop, count]);
                requestAnimationFrame(next);
            };
            next();
        });
    }

    // A file that a sync brings above the view while the list still flies.
    async flung(w, page, finger) {
        let tries = 0;
        for (const name of ["Aab", "Aac", "Aad", "Aae"]) {
            tries++;
            w.server.write(`Projects/Photos/${name} new.png`, "made up\n");
            const before = this.count(await this.look(page));
            await this.record(page);
            // Toward the end of the list in one try, and back in the next.
            const [from, to] = tries % 2 ? [520, 180] : [200, 540];
            await finger.drag([150, from], [150, to], 90);
            // The sync starts while the list flies.
            await page.evaluate(
                (id) => void window.__TAURI_INTERNALS__.invoke("sync_now", { repo_id: id }),
                w.repo.id,
            );
            await page.until(
                `${before + 1} files`,
                async () => this.count(await this.look(page)) === before + 1,
            );
            await w.sleep(400);
            const frames = await page.evaluate(() => {
                const all = window.foliumFrames;
                window.foliumFrames = null;
                return all;
            });
            const at = frames.findIndex(([, count]) => count === before + 1);
            const steps = (part) => part.slice(1).map(([y], i) => Math.round(y - part[i][0]));
            const ahead = steps(frames.slice(Math.max(0, at - 12), at));
            const behind = steps(frames.slice(at - 1, at + 25));
            w.say(
                `fling ${tries}: px for each frame before the file [${ahead}], after [${behind}]`,
            );
            await this.rest(w, page);
            // A list that stood or nearly stood when the file came says nothing about a fling.
            const speed = ahead.slice(-4).reduce((sum, step) => sum + Math.abs(step), 0) / 4;
            if (speed < 5) continue;
            const goes = behind.slice(2).some((step) => Math.abs(step) >= 3);
            w.check(goes, "a file that arrived stopped the fling");
            w.say("a file that arrived during a fling did not stop it");
            return;
        }
        w.say(`no file of ${tries} arrived while the list still flew fast`);
    }

    async close(w, page, finger) {
        const line = await page.evaluate(() => {
            const one = document.querySelector("button[aria-label^='Close ']");
            const { left, right, top, bottom } = one.getBoundingClientRect();
            return [(left + right) / 2, (top + bottom) / 2];
        });
        await finger.drag(line, line, 900);
        await w.sleep(800);
        w.check((await this.look(page)).menu, "a long press on the line opened no menu");
        w.check(/rename/i.test(await page.text()), "not the menu of a folder");
        w.say("a long press on the folder line opens its menu");
        w.phone.back();
        await page.until("no menu", async () => !(await this.look(page)).menu);
        await w.sleep(800);
        await finger.tap("Close Photos");
        this.shoot(w, "closed");
        const seen = await this.rest(w, page);
        const row = seen.rows.find((one) => one.name === "Photos");
        w.check(row && row.top >= 0 && row.bottom <= seen.bar.top, "the folder is not in view");
        w.check(!seen.rows.some((one) => /\d{3}\.png$/.test(one.name)), "the folder stays open");
        w.say(`a tap on the top line closes the folder, and its row is at ${row.top} px`);
    }

    async up(w, page, finger) {
        await finger.tap("Photos");
        const more = await page.until("the row for the rest", async () =>
            (await this.look(page)).rows.find((row) => /^Show \d+ more$/.test(row.name)),
        );
        await this.tapRow(w, page, finger, more.name);
        for (let at = 0; at < 4; at++) await this.swipe(w, page, finger, 320);
        await finger.tap("Projects", "nav[aria-label=Path]");
        let seen = await this.rest(w, page);
        const projects = seen.rows.find((one) => one.name === "Projects");
        const under = seen.lines?.bottom ?? 0;
        w.check(
            projects && Math.abs(projects.top - under) < 3,
            `Projects at ${projects?.top}, lines end ${under}, scroll ${seen.scroll} of ${seen.most}, ` +
                `line ${seen.line}`,
        );
        w.say("Projects in the path comes to the top and stays open");
        for (let at = 0; at < 3; at++) seen = await this.swipe(w, page, finger, 320);
        await finger.tap("Workshop", "nav[aria-label=Path]");
        seen = await this.rest(w, page);
        w.check(seen.line === "Workshop", `the line says ${seen.line}`);
        const first = seen.rows.find((one) => one.name === "Projects");
        const off = first ? first.top - seen.lines.bottom : Infinity;
        w.check(Math.abs(off) < 3, `the first row is ${off} px below the line`);
        w.check(await finger.control("Search"), "search is out of reach");
        w.say("Workshop in the path shows its line, search, and its first row right below");
        this.shoot(w, "notebook");
    }

    async artifact(w, page, finger) {
        await finger.tap("Close Workshop");
        await this.rest(w, page);
        await finger.tap("Artifacts");
        // The pictures of the list are many, and the page is the only one of its kind.
        await finger.tap("Pages");
        const card = await page.until("the card of the page", async () => {
            const box = await page.evaluate(() => {
                const one = [...document.querySelectorAll("[aria-label^='Wall plan']")].find(
                    (found) => found.checkVisibility(),
                );
                if (!one) return null;
                const { left, right, top, bottom } = one.getBoundingClientRect();
                return [(left + right) / 2, (top + bottom) / 2];
            });
            await w.sleep(500);
            return box;
        });
        await finger.drag(card, card, 900);
        await w.sleep(800);
        await finger.tap("Open its folder");
        await page.until("the file in the list", () =>
            page.evaluate(() => !!document.querySelector("section.files [aria-selected=true]")),
        );
        const seen = await this.rest(w, page);
        const file = seen.rows.find((row) => row.selected);
        w.check(file.name === "Wall plan", `marked is ${file.name}`);
        const middle = (seen.list.top + seen.list.bottom) / 2;
        w.check(file.top > 110 && file.bottom < seen.bar.top, "the file is not in view");
        w.check(await finger.control("Back"), "no arrow back");
        const off = Math.round((file.top + file.bottom) / 2 - middle);
        w.say(`Open its folder: the file is marked ${off} px from the middle, with an arrow back`);
        this.shoot(w, "artifact");
        await finger.tap("Projects", "nav[aria-label=Path]");
        const up = (await this.rest(w, page)).rows.find((row) => row.name === "Projects");
        w.check(up && up.top < middle, "Projects did not come up");
        w.say("Projects in the path comes to the top");
        w.phone.back();
        await page.until("the artifacts again", () =>
            page.evaluate(
                () =>
                    !document
                        .querySelector("section.files")
                        .checkVisibility({ visibilityProperty: true }),
            ),
        );
        w.say("Back returns to the artifacts");
    }
}
