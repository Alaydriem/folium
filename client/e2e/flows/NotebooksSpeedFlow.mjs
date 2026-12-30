import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// How fast the views of twelve notebooks with 10,000 notes are, all of them made up.
export class NotebooksSpeedFlow {
    name = "speed of twelve notebooks";
    // It is heavy, so it runs only when it is named.
    asked = true;

    static LARGE = "Herbarium";

    static SMALL = [
        "Orchard",
        "Greenhouse",
        "Compost",
        "Beehives",
        "Seed bank",
        "Pond life",
        "Tool shed",
        "Bird table",
        "Rose walk",
        "Vegetables",
        "Weather log",
    ];

    // The one that a click opens after a reload.
    static OPENED = "Orchard";

    static LIMIT = 200;

    static notebooks() {
        const rest = 5000;
        const each = Math.floor(rest / NotebooksSpeedFlow.SMALL.length);
        const over = rest % NotebooksSpeedFlow.SMALL.length;
        return [
            [NotebooksSpeedFlow.LARGE, rest],
            ...NotebooksSpeedFlow.SMALL.map((name, at) => [name, each + (at < over ? 1 : 0)]),
        ];
    }

    // Folders three deep, and a link in each tenth note.
    fill(root, count) {
        const made = new Set();
        for (let at = 0; at < count; at++) {
            const folder = path.join(root, `Area ${at % 5}`, `Row ${at % 20}`, `Plot ${at % 40}`);
            if (!made.has(folder)) {
                fs.mkdirSync(folder, { recursive: true });
                made.add(folder);
            }
            const link = at % 10 === 0 ? ` See [[Note ${(at + 7) % count}]].` : "";
            fs.writeFileSync(path.join(folder, `Note ${at}.md`), `A made-up bed.${link}\n`);
        }
    }

    async prepare(s) {
        for (const name of Object.keys(s.repos)) {
            await s.app.invoke("remove_repo", { repo_id: s.repos[name].id });
            delete s.repos[name];
        }
        for (const [name, count] of NotebooksSpeedFlow.notebooks()) {
            const root = s.folder(name);
            this.fill(root, count);
            const made = spawnSync("git", ["init", "--initial-branch=main", root]);
            s.check(made.status === 0, "no git");
            await s.addRepo(root);
        }
        let notes = 0;
        for (const repo of Object.values(s.repos)) {
            notes += await s.app.invoke("count_notes", { repo_id: repo.id });
        }
        s.check(notes === 10000, `${notes} notes, not 10000`);
        // The work that follows an added notebook is not part of a measurement.
        await s.page.waitForTimeout(15000);
    }

    row(s, name) {
        return s.sidebar().getByRole("group", { name, exact: true }).locator("[data-notebook]");
    }

    // A reload with every notebook closed and no tab, so that no file list is in memory.
    async fresh(s) {
        await s.reset();
        const open = s.sidebar().locator('[data-notebook][aria-expanded="true"]');
        for (let tries = 0; tries < 12 && (await open.count()) > 0; tries++) {
            await open.first().click();
        }
        // The choice is saved before the page goes.
        await s.page.waitForTimeout(500);
        await s.reload();
        await s.page.waitForTimeout(2000);
    }

    // Runs `probe` from the start of the reloaded page, and gives what it kept when it was done.
    async reloaded(s, probe, about) {
        const cdp = await s.page.context().newCDPSession(s.page);
        // The pixel ratio and the size of the window stay: they are set on another session.
        await cdp.send("Page.enable");
        const { identifier } = await cdp.send("Page.addScriptToEvaluateOnNewDocument", {
            source: `(${probe})(${JSON.stringify(about)})`,
        });
        try {
            await s.page.reload();
            await s.page.waitForFunction(() => window.speed?.done, null, { timeout: 60000 });
            return await s.page.evaluate(() => window.speed);
        } finally {
            await cdp.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
            await cdp.detach();
        }
    }

    // Runs in the page: all rows, then a click on one until its folders are there.
    static sidebarProbe = (name) => {
        const speed = (window.speed = { done: false });
        let pressed = -Infinity;
        const step = () => {
            const rows = document.querySelectorAll('nav[aria-label="Sidebar"] [data-notebook]');
            const group = document.querySelector(`[role="group"][aria-label="${name}"]`);
            const row = group?.querySelector("[data-notebook]");
            if (rows.length === 12 && row) {
                speed.rows ??= performance.now();
                if (group.querySelector('[role="treeitem"]')) {
                    const [page] = performance.getEntriesByType("navigation");
                    speed.load = page.domContentLoadedEventEnd;
                    speed.opened = performance.now();
                    speed.done = true;
                    return;
                }
                // A click that came before the page was ready for it is made again.
                const closed = row.getAttribute("aria-expanded") !== "true";
                if (closed && performance.now() - pressed > 500) {
                    pressed = performance.now();
                    row.click();
                }
            }
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    };

    // Runs in the page: the list of a phone, with a row for each of its notebooks.
    static phoneProbe = () => {
        const speed = (window.speed = { done: false });
        const step = () => {
            const files = document.querySelector("section.files");
            const shown = files?.checkVisibility({ visibilityProperty: true });
            if (shown && files.querySelectorAll("[data-notebook]").length === 12) {
                const [page] = performance.getEntriesByType("navigation");
                speed.load = page.domContentLoadedEventEnd;
                speed.rows = performance.now();
                speed.done = true;
                return;
            }
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
    };

    // The time from a press of `button` until the page has drawn what `kind` names. The test of
    // it is in the page, so that no call to the driver is part of the time.
    async pressed(button, kind, name = "") {
        return button.evaluate(
            (element, [kind, name]) =>
                new Promise((done, failed) => {
                    const row = `[role="group"][aria-label="${name}"] [role="treeitem"]`;
                    const holds = () => {
                        if (kind === "files") return !!document.querySelector(row);
                        if (kind === "no files") return !document.querySelector(row);
                        const counts = [...document.querySelectorAll("button.island .count")];
                        return (
                            counts.length === 12 && counts.every((one) => one.textContent.trim())
                        );
                    };
                    const start = performance.now();
                    element.click();
                    const step = () => {
                        if (holds()) {
                            setTimeout(() => done(performance.now() - start));
                        } else if (performance.now() - start > 60000) {
                            failed(new Error(`not drawn after 60 s: ${kind}`));
                        } else {
                            requestAnimationFrame(step);
                        }
                    };
                    requestAnimationFrame(step);
                }),
            [kind, name],
        );
    }

    median(list) {
        return [...list].sort((a, b) => a - b)[1];
    }

    said(list) {
        const all = list.map((time) => time.toFixed(0)).join(", ");
        return `${this.median(list).toFixed(0)} ms (${all})`;
    }

    async sidebarTimes(s) {
        const times = { rows: [], opened: [], load: [] };
        for (let run = 0; run < 3; run++) {
            await this.fresh(s);
            const found = await this.reloaded(
                s,
                NotebooksSpeedFlow.sidebarProbe,
                NotebooksSpeedFlow.OPENED,
            );
            times.rows.push(found.rows);
            times.opened.push(found.opened);
            times.load.push(found.load);
        }
        return times;
    }

    async largeTimes(s) {
        const times = [];
        for (let run = 0; run < 3; run++) {
            await this.fresh(s);
            const name = NotebooksSpeedFlow.LARGE;
            times.push(await this.pressed(this.row(s, name), "files", name));
        }
        return times;
    }

    // The large notebook is open, so that its files go and come with it.
    async eyeTimes(s) {
        const name = NotebooksSpeedFlow.LARGE;
        await this.fresh(s);
        await this.row(s, name).click();
        await s.sidebar().getByRole("treeitem").first().waitFor();
        await s.page.waitForTimeout(1000);
        const times = { hide: [], show: [] };
        for (let run = 0; run < 3; run++) {
            const hide = s.sidebar().getByRole("button", { name: `Hide ${name}`, exact: true });
            times.hide.push(await this.pressed(hide, "no files", name));
            await s.page.waitForTimeout(1000);
            const show = s.sidebar().getByRole("button", { name: `Show ${name}`, exact: true });
            times.show.push(await this.pressed(show, "files", name));
            await s.page.waitForTimeout(1000);
        }
        return times;
    }

    async graphTimes(s) {
        const times = [];
        for (let run = 0; run < 3; run++) {
            await this.fresh(s);
            const graph = s.sidebar().getByRole("button", { name: "Graph", exact: true });
            times.push(await this.pressed(graph, "graph"));
        }
        return times;
    }

    async phoneTimes(s) {
        const times = { rows: [], load: [] };
        for (let run = 0; run < 3; run++) {
            await s.size(null);
            await this.fresh(s);
            await s.size([390, 844]);
            const found = await this.reloaded(s, NotebooksSpeedFlow.phoneProbe);
            times.rows.push(found.rows);
            times.load.push(found.load);
        }
        await s.size(null);
        return times;
    }

    async run(s) {
        await this.prepare(s);
        const lines = [];
        const say = (line) => {
            lines.push(line);
            s.note(line);
            // Written each time, so that a later failure keeps what was measured.
            fs.writeFileSync(path.join(s.shots, "speed.txt"), `${lines.join("\n")}\n`);
        };

        const side = await this.sidebarTimes(s);
        const after = side.opened.map((time, at) => time - side.load[at]);
        say(
            `(a) reload to 12 rows and the folders of one (compared with ` +
                `${NotebooksSpeedFlow.LIMIT} ms): ${this.said(side.opened)}; rows alone ` +
                `${this.said(side.rows)}; the page's own load ${this.said(side.load)}; ` +
                `after that load ${this.said(after)}`,
        );
        say(`(b) open the notebook with 5,000 notes: ${this.said(await this.largeTimes(s))}`);
        const eye = await this.eyeTimes(s);
        say(`(c) hide that notebook: ${this.said(eye.hide)}; show it: ${this.said(eye.show)}`);
        say(`(d) graph of 12 closed notebooks: ${this.said(await this.graphTimes(s))}`);
        const phone = await this.phoneTimes(s);
        say(
            `(e) phone, 390 px, reload to the list: ${this.said(phone.rows)}; the page's own ` +
                `load ${this.said(phone.load)}`,
        );

        const opened = this.median(side.opened);
        s.check(
            opened <= NotebooksSpeedFlow.LIMIT,
            `the sidebar: ${opened.toFixed(0)} ms, the limit is ${NotebooksSpeedFlow.LIMIT}`,
        );
    }
}
