import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

// The clock of a note that another program changed, and what one sync did to a note or a page.
export class WhatChangedFlow {
    name = "what changed";

    static REPO = "Orchard journal";
    static NOTE = "Beds/Water plan.md";
    static OTHER = "Plants/Tomato.md";
    static LONG = "Beds/Bed log.md";
    static PAGE = "Seasons/Rain chart.html";
    static NEW = "Clippings/Seed swap.md";
    static PC = [1440, 900];
    static PHONE = [390, 844];
    static OLD = [
        "The [[North bed]] dries first, because the wall holds the heat all evening. Water it",
        "every evening and let the [[Rain barrel]] do most of the work.\n\nAsk about a longer hose.\n",
    ].join(" ");
    static CHANGED = [
        "The [[North bed]] dries first, because the wall holds the heat until midnight. Water it",
        "before sunrise and let the [[Rain barrel]] do most of the work.\n\nThe Tomato rows want a",
        "deep soak twice a week, never a little every day.\n",
    ].join(" ");

    static chart(values, colors) {
        const bars = values
            .map((value, at) => {
                const color = colors[at % colors.length];
                return `<i style="height:${value}px;background:${color}"></i>`;
            })
            .join("");
        return `<!doctype html>
<meta charset="utf-8">
<title>Rain chart</title>
<style>
body { margin: 0; padding: 24px; background: #191b1a; color: #ddd; font: 18px sans-serif; }
div { display: flex; align-items: flex-end; gap: 24px; height: 420px; }
i { flex: 1; border-radius: 8px; }
button { margin-top: 24px; font: inherit; padding: 8px 16px; }
</style>
<div>${bars}</div>
<button id="add">Add a reading</button>
<p id="out"></p>
<script>
let count = Number(localStorage.getItem("readings") || 0);
const show = () => (out.textContent = "Readings: " + count);
add.onclick = () => {
    count += 1;
    localStorage.setItem("readings", String(count));
    show();
};
show();
</script>
`;
    }

    static PAGE_OLD = WhatChangedFlow.chart([180, 140, 200, 270, 340, 160], ["#6b8790"]);
    static PAGE_NEW = WhatChangedFlow.chart(
        [180, 140, 200, 270, 340, 170, 120, 150, 310, 400, 360, 260],
        ["#7c9ca6", "#c99e74"],
    );

    static log(first) {
        const days = Array.from(
            { length: 60 },
            (_, at) => `Day ${at + 1}: the beds had water and the barrel was checked.`,
        );
        return `${[first, ...days].join("\n\n")}\n`;
    }

    async run(s) {
        // What the app does wrong is gathered, so that the rest of the flow still runs.
        const faults = [];
        const settings = await s.app.invoke("get_app_settings");
        await s.app.invoke("set_app_settings", {
            settings: {
                ...settings,
                author_name: "Made Up",
                author_email: "made-up@example.invalid",
            },
        });
        const root = this.prepare(s, settings.device_name);
        const repo = await s.app.invoke("add_repo", { request: { kind: "Open", root } });
        s.repos[repo.name] = repo;
        await s.reload();
        await s.until("a notebook that keeps versions", async () => {
            const state = await s.app.invoke("get_sync_state", { repo_id: repo.id });
            return state.kind === "Idle";
        });
        await s.size(WhatChangedFlow.PC);

        await this.quiet(s, faults);
        await this.words(s, faults);
        await this.done(s, faults);
        await this.narrow(s, faults);
        await this.long(s, faults);
        await this.history(s, repo, root, faults);
        await this.phone(s, faults);

        await s.size(null);
        await s.reset();
        await s.app.invoke("remove_repo", { repo_id: repo.id });
        delete s.repos[repo.name];
        await s.reload();
        s.check(faults.length === 0, faults.join("; "));
    }

    git(root, args, at = Date.now()) {
        const date = new Date(at).toISOString();
        const who = ["-c", "user.name=Made Up", "-c", "user.email=made-up@example.invalid"];
        const done = spawnSync("git", ["-C", root, ...who, ...args], {
            encoding: "utf8",
            env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
        });
        if (done.status !== 0) throw new Error(`git ${args[0]}: ${done.stderr}`);
        return done.stdout.trim();
    }

    // A made-up garden notebook with some older syncs, so that the history is longer than the
    // window.
    prepare(s, device) {
        const root = s.folder(WhatChangedFlow.REPO);
        const put = (name, text) => {
            fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
            fs.writeFileSync(path.join(root, name), text);
        };
        const commit = (from, hours) => {
            const at = Date.now() - hours * 3600_000;
            this.git(root, ["add", "-A"], at);
            this.git(
                root,
                ["commit", "-q", "-m", `Update from ${from}\n\nFolium-Device: ${from}`],
                at,
            );
        };
        const tomato = (row) => `Tomatoes stand by the door.\n\nRows: ${row}.\n`;
        fs.mkdirSync(root, { recursive: true });
        this.git(root, ["init", "-q", "--initial-branch=main"]);
        put(WhatChangedFlow.NOTE, WhatChangedFlow.OLD);
        put(WhatChangedFlow.OTHER, tomato(1));
        put(WhatChangedFlow.LONG, WhatChangedFlow.log("The log of the beds."));
        put(WhatChangedFlow.PAGE, WhatChangedFlow.PAGE_OLD);
        put("Beds/North bed.md", "The wall is warm.\n");
        put("Plants/Rain barrel.md", "The barrel holds rain.\n");
        commit(device, 200);
        for (let row = 2; row <= 7; row++) {
            put(WhatChangedFlow.OTHER, tomato(row));
            commit("Phone", 150 - row * 10);
        }
        return root;
    }

    read(s, relative) {
        return s.read(WhatChangedFlow.REPO, relative)?.replaceAll("\r\n", "\n");
    }

    write(s, relative, text) {
        s.write(WhatChangedFlow.REPO, relative, text);
    }

    open(s, relative) {
        return s.openNote(WhatChangedFlow.REPO, relative);
    }

    shown(s, part) {
        return s.page.locator(`.screen:not([hidden]) ${part}`);
    }

    button(s, name) {
        return s.page.getByRole("button", { name, exact: true }).locator("visible=true");
    }

    // The one in the message. The bar of a phone has an "Undo" of its own for typing.
    undo(s) {
        return s.page.locator(".folium-toast-action:visible").filter({ hasText: "Undo" });
    }

    clock(s) {
        return this.button(s, "What changed");
    }

    async clockShows(s) {
        await s.until("the clock", async () => (await this.clock(s).count()) === 1);
    }

    async noClock(s, faults, when) {
        await s.page.waitForTimeout(1500);
        if (await this.clock(s).count()) faults.push(`a clock ${when}`);
    }

    async marks(s, tag) {
        return (await s.page.locator(`${tag}:visible`).allInnerTexts()).join(" | ");
    }

    async marked(s, faults, where) {
        await s.until(`the marks ${where}`, async () =>
            (await this.marks(s, "ins")).includes("until midnight"),
        );
        const added = await this.marks(s, "ins");
        const removed = await this.marks(s, "del");
        s.note(`${where}: added ${added}; removed ${removed}`);
        const lacks = (text, words) => words.filter((one) => !text.includes(one));
        const missing = [
            ...lacks(added, ["until midnight", "before sunrise", "deep soak"]),
            ...lacks(removed, ["all evening", "every evening", "longer hose"]),
        ];
        if (missing.length) faults.push(`not marked ${where}: ${missing.join(", ")}`);
    }

    // Brings the old text back and takes that back, with the file on the disk both times.
    async bringAndUndo(s, faults, where) {
        await this.button(s, "Bring back the old text").click();
        await s.until(
            `the old text on the disk ${where}`,
            () => this.read(s, WhatChangedFlow.NOTE) === WhatChangedFlow.OLD,
        );
        await this.pressUndo(s, faults, where);
        await this.noClock(s, faults, `after Undo ${where}`);
    }

    // A person reads the message first. A press that does nothing is a fault, and a second press
    // lets the rest of the flow run.
    async pressUndo(s, faults, where) {
        const restored = () => this.read(s, WhatChangedFlow.NOTE) === WhatChangedFlow.CHANGED;
        const look = () =>
            this.undo(s).evaluate((button) => {
                const on = document.activeElement.closest(".cm-content") ? "the text" : "no text";
                return { y: Math.round(button.getBoundingClientRect().y), on };
            });
        await this.undo(s).waitFor();
        await s.page.waitForTimeout(700);
        const before = await look();
        await this.undo(s).click();
        const first = await s.until("the first press on Undo", restored, 2500).catch(() => false);
        if (!first) {
            const after = await look();
            faults.push(`the first press on "Undo" ${where} does nothing`);
            s.note(
                `"Undo" ${where}: before the press at y ${before.y}, focus in ${before.on}; ` +
                    `after it at y ${after.y}, focus in ${after.on}`,
            );
            await this.undo(s).click();
        }
        await s.until(`the changed text on the disk again ${where}`, restored);
    }

    // The words of the window and of the sidebar, without the line that tells of the last sync.
    async wordsShown(s) {
        const text = async (part) => (await part.innerText()).split("\n");
        const lines = [...(await text(s.sidebar())), ...(await text(s.page.locator("main.main")))];
        return lines.filter((line) => !/^(Synced|Saved|Syncing)/.test(line)).join("\n");
    }

    // A change from outside says nothing until the note is open.
    async quiet(s, faults) {
        await this.open(s, WhatChangedFlow.NOTE);
        await this.open(s, WhatChangedFlow.OTHER);
        await s.reset();
        await s.useRepo(WhatChangedFlow.REPO);
        await s.row(WhatChangedFlow.NOTE);
        await s.page.waitForTimeout(1500);
        const before = await this.wordsShown(s);
        await s.shot("pc-home-before");
        this.write(s, WhatChangedFlow.NOTE, WhatChangedFlow.CHANGED);
        await s.page.waitForTimeout(4000);
        const after = await this.wordsShown(s);
        await s.shot("pc-home-after");
        if (after !== before) {
            const news = after.split("\n").filter((line) => !before.split("\n").includes(line));
            faults.push(`the home screen or the list changed: ${news.join(", ") || "order"}`);
        }
        s.check((await this.clock(s).count()) === 0, "a clock with no note open");
        if (await s.page.locator(".folium-toast.is-on").count()) faults.push("a message showed");

        await this.open(s, WhatChangedFlow.NOTE);
        await this.clockShows(s);
        await s.page.waitForTimeout(600);
        await s.shot("pc-mark");
    }

    async words(s, faults) {
        await this.clock(s).click();
        await this.marked(s, faults, "in the note");
        if (await this.clock(s).count()) faults.push("a clock while the change shows");
        await s.page.waitForTimeout(500);
        await s.shot("pc-words");
        await this.bringAndUndo(s, faults, "on a PC");
    }

    // "Done" has to take a press of the mouse. If something lies over it, that is a fault, and the
    // keys press it so that the rest of the flow still runs.
    async pressDone(s, faults) {
        const done = this.button(s, "Done");
        await done.waitFor();
        await done.scrollIntoViewIfNeeded();
        const over = await done.evaluate((button) => {
            const { x, y, width, height } = button.getBoundingClientRect();
            const hit = document.elementFromPoint(x + width / 2, y + height / 2);
            return button.contains(hit) ? null : (hit.closest("[class]")?.className ?? hit.tagName);
        });
        if (over === null) return done.click();
        const size = await s.page.evaluate(() => innerWidth);
        const fault = `"Done" lies under "${over.split(" ")[0]}" at ${size} px`;
        if (!faults.includes(fault)) {
            faults.push(fault);
            const box = await done.boundingBox();
            await s.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
            await s.page.waitForTimeout(500);
            await s.shot(`pc-done-covered-${size}`);
        }
        await done.press("Enter");
    }

    // "Done" ends the clock, and typing makes none.
    async done(s, faults) {
        // The note is open, so this clock comes while the person looks at it.
        this.write(s, WhatChangedFlow.NOTE, WhatChangedFlow.OLD);
        await this.clockShows(s);
        await this.clock(s).click();
        await this.pressDone(s, faults);
        await s.until("the change gone", async () => (await this.button(s, "Done").count()) === 0);
        await this.noClock(s, faults, "after Done");
        const focus = await s.page.evaluate(() => {
            const on = document.activeElement;
            return on.closest(".cm-content") ? "the text of the note" : on.tagName;
        });
        s.note(`after Done the focus is on ${focus}`);
        await s.shot("pc-after-done");

        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.type("The hose is on the hook.");
        await s.until("the typed words on the disk", () =>
            this.read(s, WhatChangedFlow.NOTE).includes("on the hook."),
        );
        await this.open(s, WhatChangedFlow.OTHER);
        await s.page.waitForTimeout(1000);
        await this.open(s, WhatChangedFlow.NOTE);
        await this.noClock(s, faults, "after own typing");
    }

    // In a narrow window the graph lies over the text, and would lie over the change.
    async narrow(s, faults) {
        this.write(s, WhatChangedFlow.NOTE, WhatChangedFlow.CHANGED);
        await this.clockShows(s);
        await s.size([700, 900]);
        await s.page.waitForTimeout(400);
        await this.button(s, "Note details").click();
        await s.page.getByRole("tab", { name: "Relations" }).locator("visible=true").click();
        await this.button(s, "Show in graph").click();
        const graph = s.page.locator('aside[aria-label="Graph of this note"]:visible');
        await graph.waitFor();
        await s.page.waitForTimeout(800);
        await s.shot("pc-700-graph");
        await this.clock(s).click();
        await this.button(s, "Done").waitFor();
        await s.page.waitForTimeout(500);
        await s.shot("pc-700-change");
        if (await graph.count()) faults.push("at 700 px the graph stays over the change");
        await this.pressDone(s, faults);
        await s.size(WhatChangedFlow.PC);
        await s.page.waitForTimeout(400);
    }

    // A click on the margin, then PageDown, and how far the box went.
    async pageDown(s, box) {
        await box.evaluate((part) => (part.scrollTop = 0));
        const { x, y, height } = await box.boundingBox();
        await s.page.mouse.click(x + 12, y + height / 2);
        const focus = await s.page.evaluate(() => {
            const on = document.activeElement;
            return `${on.tagName.toLowerCase()}.${[...on.classList].join(".")}`;
        });
        await s.page.keyboard.press("PageDown");
        await s.page.waitForTimeout(800);
        return { moved: Math.round(await box.evaluate((part) => part.scrollTop)), focus };
    }

    async long(s, faults) {
        await this.open(s, WhatChangedFlow.LONG);
        await this.open(s, WhatChangedFlow.OTHER);
        await s.page.waitForTimeout(1000);
        this.write(s, WhatChangedFlow.LONG, WhatChangedFlow.log("The log of all the beds."));
        await s.page.waitForTimeout(500);
        await this.open(s, WhatChangedFlow.LONG);
        await this.clockShows(s);
        await this.clock(s).click();
        await this.button(s, "Done").waitFor();
        await s.page.waitForTimeout(500);
        const change = await this.pageDown(s, s.page.locator(".change:visible .scroll"));
        s.note(`before Done: PageDown moved ${change.moved} px, focus on ${change.focus}`);
        await s.shot("pc-long-change");
        if (!change.moved) faults.push("PageDown does not scroll the change of a long note");
        await this.pressDone(s, faults);
        await s.page.waitForTimeout(500);
        const note = await this.pageDown(s, this.shown(s, ".note-page .scroll"));
        s.note(`after Done: PageDown moved ${note.moved} px, focus on ${note.focus}`);
        if (!note.moved) faults.push("PageDown does not scroll a long note after Done");
    }

    async stored(s) {
        const repo = s.repos[WhatChangedFlow.REPO];
        const data = await s.app.invoke("artifact_storage_all", {
            repo_id: repo.id,
            path: WhatChangedFlow.PAGE,
        });
        return data.readings;
    }

    async frame(s) {
        const frame = this.shown(s, "iframe");
        await frame.waitFor();
        return (await frame.elementHandle()).contentFrame();
    }

    async press(s, frame, before) {
        await s.until("the old count in the page", async () =>
            (await frame.locator("#out").innerText()).includes(`Readings: ${before}`),
        );
        await frame.getByRole("button", { name: "Add a reading" }).click();
        await s.until("one reading more", async () =>
            (await frame.locator("#out").innerText()).includes(`Readings: ${before + 1}`),
        );
    }

    // The arrow of the change page. The window has one of its own on a PC.
    arrow(s) {
        return this.shown(s, ".change-screen").getByRole("button", { name: "Back", exact: true });
    }

    row(s, title) {
        return this.shown(s, "button.history-row.open").filter({ hasText: title }).first();
    }

    place(s) {
        return this.shown(s, "div.history").evaluate((box) => Math.round(box.scrollTop));
    }

    async pictures(s) {
        for (const side of ["Before", "After"]) {
            await s.until(
                `the picture ${side}`,
                () =>
                    this.button(s, side)
                        .locator("img")
                        .evaluate((image) => image.naturalWidth > 0),
                60000,
            );
        }
    }

    // The back key on the side of a mouse, with the pointer on the middle of an element.
    async sideMouse(s, over) {
        const cdp = await s.page.context().newCDPSession(s.page);
        const box = await over.boundingBox();
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
        await s.page.waitForTimeout(200);
        const at = { x, y, button: "back", clickCount: 1 };
        await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", buttons: 8, ...at });
        await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", buttons: 0, ...at });
        await cdp.detach();
    }

    // A page in a frame takes the side keys of the mouse for itself, so the pointer is on the bar.
    async mouseFromVersion(s) {
        await this.sideMouse(s, this.shown(s, ".change-screen .head"));
    }

    // From an old version back to the pictures, and from those to the same place in the history.
    async versions(s, faults, place, first, back, way) {
        await this.button(s, "Before").click();
        const old = await this.frame(s);
        await s.until("the old page", () => old.locator("#out").isVisible());
        await s.page.waitForTimeout(800);
        await first();
        await s.until(`the pictures by ${way}`, async () => {
            return (await this.button(s, "After").count()) === 1;
        });
        await back();
        await s.until(`Sync history by ${way}`, async () => {
            return (await this.shown(s, "div.history").count()) === 1;
        });
        await s.page.waitForTimeout(600);
        const now = await this.place(s);
        s.note(`${way}: Sync history at ${now} px, left at ${place} px`);
        if (Math.abs(now - place) > 2) faults.push(`${way} lost the place: ${now} for ${place}`);
    }

    async openHistory(s) {
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        await s.page.getByRole("button", { name: `More for ${WhatChangedFlow.REPO}` }).click();
        await s.page.getByRole("menuitem", { name: "Sync history" }).click();
        await this.row(s, "Rain chart").waitFor();
    }

    async history(s, repo, root, faults) {
        await s.reset();
        await s.useRepo(WhatChangedFlow.REPO);
        const count = () => Number(this.git(root, ["rev-list", "--count", "HEAD"]));
        const sync = () => s.app.invoke("sync_now", { repo_id: repo.id });
        // What the steps before left is in a sync of its own.
        await sync();
        await s.page.waitForTimeout(3000);
        const before = count();
        const text = this.read(s, WhatChangedFlow.NOTE).replace("until midnight", "until morning");
        this.write(s, WhatChangedFlow.NOTE, `${text}\nCut the grass on Sunday.\n`);
        this.write(s, WhatChangedFlow.PAGE, WhatChangedFlow.PAGE_NEW);
        this.write(s, WhatChangedFlow.NEW, "Beans for seeds of squash.\n");
        await sync();
        await s.until("a sync with the three files", () => count() > before, 30000);
        await s.page.waitForTimeout(2000);
        const files = this.git(root, ["show", "--name-only", "--format=", "HEAD"]).split("\n");
        s.check(files.length === 3, `the newest sync holds: ${files.join(", ")}`);

        // The present page gets data of its own.
        await (await s.row(WhatChangedFlow.PAGE)).click();
        const present = await this.frame(s);
        await this.press(s, present, 0);
        await this.press(s, present, 1);
        await s.until("the data of the present page", async () => (await this.stored(s)) === "2");
        await s.reset();

        await this.openHistory(s);
        await s.page.waitForTimeout(800);
        await s.shot("pc-history");

        await this.row(s, "Water plan").click();
        await s.until("the marks of the sync", async () => {
            const added = await this.marks(s, "ins");
            return added.includes("morning") && (await this.marks(s, "del")).includes("midnight");
        });
        await s.page.waitForTimeout(500);
        await s.shot("pc-history-note");
        await this.arrow(s).click();

        await this.row(s, "Rain chart").waitFor();
        await s.page.waitForTimeout(600);
        await this.shown(s, "div.history").evaluate((box) => (box.scrollTop = 90));
        const place = await this.place(s);
        s.check(place > 0, "Sync history is too short to scroll");
        await this.row(s, "Rain chart").click();
        await this.pictures(s);
        await s.page.waitForTimeout(500);
        await s.shot("pc-page");

        await this.button(s, "Before").click();
        const old = await this.frame(s);
        await s.page.waitForTimeout(600);
        await this.press(s, old, 0);
        await s.shot("pc-before");
        await s.page.waitForTimeout(1500);
        const kept = await this.stored(s);
        if (kept !== "2") faults.push(`the old page wrote over the stored data: ${kept}`);
        await this.arrow(s).click();
        await this.pictures(s);
        await this.arrow(s).click();
        await this.row(s, "Rain chart").waitFor();
        await s.page.waitForTimeout(600);
        const now = await this.place(s);
        if (Math.abs(now - place) > 2) faults.push(`the arrow lost the place: ${now} for ${place}`);

        await this.row(s, "Rain chart").click();
        const arrow = () => this.arrow(s).click();
        await this.versions(s, faults, place, arrow, arrow, "the arrow");
        await this.row(s, "Rain chart").click();
        await this.versions(
            s,
            faults,
            place,
            () => this.mouseFromVersion(s),
            () => this.sideMouse(s, this.shown(s, ".change-screen")),
            "the mouse key",
        );

        await this.row(s, "Rain chart").click();
        const page = () => this.read(s, WhatChangedFlow.PAGE);
        await this.button(s, "Bring back the old page").click();
        await s.until("the old page on the disk", () => page() === WhatChangedFlow.PAGE_OLD);
        await s.shot("pc-page-back");
        await this.undo(s).click();
        await s.until("the new page on the disk", () => page() === WhatChangedFlow.PAGE_NEW);
        await this.arrow(s).click();
        await this.row(s, "Rain chart").waitFor();
    }

    async phone(s, faults) {
        await s.size(null);
        await s.size(WhatChangedFlow.PC);
        await s.reset();
        this.write(s, WhatChangedFlow.NOTE, WhatChangedFlow.OLD);
        await this.open(s, WhatChangedFlow.NOTE);
        // Leaving it once ends the clock that the sync left.
        await this.open(s, WhatChangedFlow.OTHER);
        await s.page.waitForTimeout(1000);
        await this.open(s, WhatChangedFlow.NOTE);
        await s.size(WhatChangedFlow.PHONE);
        await s.page.waitForTimeout(400);
        await this.noClock(s, faults, "on a note that was read");
        this.write(s, WhatChangedFlow.NOTE, WhatChangedFlow.CHANGED);
        await this.clockShows(s);
        await s.page.waitForTimeout(600);
        await s.shot("phone-mark");
        await this.clock(s).click();
        await this.marked(s, faults, "on a phone");
        if (await this.clock(s).count()) faults.push("a clock while the change shows on a phone");
        await s.page.waitForTimeout(500);
        await s.shot("phone-words");
        await this.bringAndUndo(s, faults, "on a phone");

        this.write(s, WhatChangedFlow.NOTE, WhatChangedFlow.OLD);
        await this.clockShows(s);
        await this.clock(s).click();
        const bring = this.button(s, "Bring back the old text");
        await bring.waitFor();
        await this.button(s, "Back").click();
        await s.until("the change gone by Back", async () => (await bring.count()) === 0);
        await this.noClock(s, faults, "after Back on a phone");
        s.check((await s.editor().count()) === 1, "Back left the note, not only the change");

        await s.size(WhatChangedFlow.PC);
        await s.reset();
        await s.useRepo(WhatChangedFlow.REPO);
        await this.openHistory(s);
        await s.size(WhatChangedFlow.PHONE);
        await this.row(s, "Rain chart").waitFor();
        await s.page.waitForTimeout(800);
        await s.shot("phone-history");
        await this.row(s, "Rain chart").click();
        await this.pictures(s);
        await s.page.waitForTimeout(500);
        await s.shot("phone-page");
        await this.button(s, "Before").click();
        const old = await this.frame(s);
        await s.page.waitForTimeout(600);
        await this.press(s, old, 0);
        await s.shot("phone-before");
        await this.arrow(s).click();
        await this.pictures(s);
        await this.arrow(s).click();
        await s.until("Sync history by the Back of the phone", async () => {
            return (await this.shown(s, "div.history").count()) === 1;
        });
    }
}
