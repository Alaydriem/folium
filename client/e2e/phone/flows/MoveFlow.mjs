import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { MoveFlow as Garden } from "../../flows/MoveFlow.mjs";
import { Paths } from "../../lib/Paths.mjs";
import { Finger } from "./Finger.mjs";

// Moves a note under a real finger: a hold gives the menu, a hold and a move drags the row into
// a folder or to the bar. It also reads what the keyboard is told about a field.
export class MoveFlow {
    name = "move files";
    limit = 10 * 60_000;

    // The flags of a text field that ask the keyboard to correct and to start with a capital.
    static CORRECT = 0x8000;
    static SENTENCES = 0x4000;

    async run(w) {
        await this.garden(w);
        let { page, finger } = await this.restart(w);
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await w.synced();
        await this.open(w, page, finger);
        await this.held(w, page, finger);
        await this.intoFolder(w, page, finger);
        await this.toBar(w, page, finger);
        await this.scroll(w, page, finger);
        await this.typing(w, page, finger);
        w.sound();
    }

    async restart(w) {
        w.phone.leavePage();
        w.phone.shell("am", "force-stop", w.phone.package);
        w.phone.open();
        await w.sleep(3000);
        const page = await w.phone.page();
        return { page, finger: new Finger(w, page) };
    }

    // Runs a script as Folium, in the files of Folium.
    script(w, text) {
        const args = ["-s", w.phone.serial, "shell", "run-as", w.phone.package, "sh"];
        return spawnSync("adb", args, { input: text, encoding: "utf8" });
    }

    // The text of a file of the notebook, or null.
    read(w, relative) {
        const done = this.script(w, `cat '${this.root}/${relative}' 2>/dev/null\n`);
        return done.status === 0 ? done.stdout.replaceAll("\r\n", "\n") : null;
    }

    // Every file of the notebook with its place, to show that nothing moved.
    listing(w) {
        const done = this.script(w, `cd '${this.root}' && find . -name '*.md' | sort\n`);
        w.check(done.status === 0, `no list of files: ${done.stderr}`);
        return done.stdout;
    }

    async garden(w) {
        const page = await w.phone.page();
        const all = await page.invoke("list_repos");
        const { root, settings } = all.find((one) => one.id === w.repo.id);
        this.root = root;
        await page.invoke("update_repo", { repo_id: w.repo.id, name: "Garden", settings });
        const lines = [`cd '${root}'`, "rm Beds.md Seeds.md"];
        for (const [name, text] of Object.entries(Garden.files())) {
            const slash = name.lastIndexOf("/");
            if (slash > 0) lines.push(`mkdir -p '${name.slice(0, slash)}'`);
            // A text in the script itself would need a temporary file, which Android refuses.
            const coded = Buffer.from(text).toString("base64");
            lines.push(`echo ${coded} | base64 -d > '${name}'`);
        }
        const done = this.script(w, `${lines.join("\n")}\n`);
        w.check(done.status === 0 && !done.stderr, `script: ${done.stderr}`);
    }

    folder() {
        const folder = process.env.FOLIUM_E2E_SHOTS ?? path.join(Paths.work, "phone-shots");
        fs.mkdirSync(folder, { recursive: true });
        return folder;
    }

    shoot(w, name) {
        w.phone.picture(path.join(this.folder(), `${name}.png`));
        w.say(`picture: ${name}.png`);
    }

    // The box of a row of the file list, once it stands still.
    async row(page, finger, label) {
        let last = "";
        return page.until(`the row ${label}`, async () => {
            const box = await finger.control(label, "section.files");
            const same = box && JSON.stringify(box) === last;
            last = JSON.stringify(box);
            return same && box;
        });
    }

    middle(box) {
        return [(box.left + box.right) / 2, (box.top + box.bottom) / 2];
    }

    expanded(page, finger, label) {
        return page.evaluate((wanted) => {
            const row = [...document.querySelectorAll("section.files [data-path]")].find(
                (one) => one.getAttribute("aria-label") === wanted,
            );
            return row?.getAttribute("aria-expanded") === "true";
        }, label);
    }

    async setOpen(page, finger, label, open) {
        if ((await this.expanded(page, finger, label)) !== open) {
            // The row can be under the bar.
            await page.evaluate((wanted) => {
                [...document.querySelectorAll("section.files [data-path]")]
                    .find((one) => one.getAttribute("aria-label") === wanted)
                    ?.scrollIntoView({ block: "center" });
            }, label);
            await finger.tap(label, "section.files");
        }
        await page.until(
            `${label} ${open ? "open" : "closed"}`,
            async () => (await this.expanded(page, finger, label)) === open,
        );
    }

    menu(page) {
        return page.evaluate(() => !!document.querySelector("[role^=menuitem]"));
    }

    // Whether the list shows, and so no file was opened over it.
    list(page) {
        return page.evaluate(() => {
            // The list is not made while the app starts with a note.
            const files = document.querySelector("section.files");
            return !!files?.checkVisibility({ visibilityProperty: true });
        });
    }

    label(page) {
        return page.evaluate(
            () => document.querySelector("[data-testid=drag-label]")?.innerText ?? null,
        );
    }

    async open(w, page, finger) {
        const closed = await page.evaluate(
            () => document.querySelector("section.files [data-notebook]").ariaExpanded === "false",
        );
        if (closed) await finger.tap("Garden");
        await this.row(page, finger, "Beds");
        await this.setOpen(page, finger, "Beds", true);
    }

    // Puts the finger on the note and holds it until the row is lifted.
    async lift(w, page, finger) {
        await finger.down(...this.middle(await this.row(page, finger, "Water plan")));
        await w.sleep(900);
        w.check(!(await this.menu(page)), "the menu showed while the finger was down");
    }

    async held(w, page, finger) {
        await this.lift(w, page, finger);
        await finger.up();
        await page.until("the menu", () => this.menu(page));
        await w.sleep(1500);
        w.check(await this.menu(page), "the menu did not stay open");
        w.check(/Move to\.\.\./.test(await page.text()), "no line Move to...");
        w.say("a hold and a lift of the finger open the menu, and it stays");
        w.phone.back();
        await page.until("no menu", async () => !(await this.menu(page)));
        await w.sleep(800);
    }

    async intoFolder(w, page, finger) {
        await this.setOpen(page, finger, "Plants", false);
        await this.lift(w, page, finger);
        await finger.move(...this.middle(await this.row(page, finger, "Plants")));
        await page.until("Plants opened by the drag", () => this.expanded(page, finger, "Plants"));
        await finger.move(...this.middle(await this.row(page, finger, "Climbers")), 3);
        await page.until("the label names Climbers", async () =>
            (await this.label(page))?.includes("to Climbers"),
        );
        // At once: a longer rest would open Climbers too.
        this.shoot(w, "phone-drag");
        await finger.up();
        const moved = "Plants/Climbers/Water plan.md";
        await w.until("the note in Climbers", () => this.read(w, moved) !== null);
        await page.until("the message", async () =>
            (await page.text()).includes(Garden.said("Climbers")),
        );
        await w.sleep(500);
        this.shoot(w, "phone-moved");
        w.check(this.read(w, Garden.NOTE) === null, "the note is still in Beds");
        w.check(await this.list(page), "a file was opened");
        w.check(!(await this.menu(page)), "a menu after the drop");
        await finger.tap("Undo");
        await w.until("the note back in Beds", () => this.read(w, Garden.NOTE) !== null);
        w.say("a drag into Climbers moved the note, opened no file, and Undo moved it back");
        await w.sleep(1500);
    }

    async toBar(w, page, finger) {
        await this.setOpen(page, finger, "Plants", false);
        await this.lift(w, page, finger);
        // The bar is there only once the finger moves.
        const [x, y] = finger.at;
        await finger.move(x, y + 40, 3);
        const bar = await page.until("the bar", () =>
            page.evaluate(() => {
                const one = document.querySelector("[data-drop-bar] > div");
                if (!one) return null;
                const { left, right, top, bottom } = one.getBoundingClientRect();
                return { left, right, top, bottom };
            }),
        );
        w.check((await page.text()).includes("Drop here to find a folder"), "no words on the bar");
        await finger.move(...this.middle(bar));
        await finger.up();
        await page.until("the window", () =>
            page.evaluate(() => !!document.querySelector("[aria-label=Folders]")),
        );
        await w.sleep(1500);
        const field = await page.evaluate(() => {
            const one = document.querySelector("[role=combobox]");
            const { left, right, top, bottom } = one.getBoundingClientRect();
            return { left, right, top, bottom };
        });
        if (!finger.keyboard()) {
            w.say("the window opened with no keyboard, so the field is tapped");
            await finger.tapAt(...this.middle(field));
        }
        await w.until("the keyboard", () => finger.keyboard());
        await page.send("Input.insertText", { text: "seed" });
        await page.until("4 found", async () => (await page.text()).includes("4 found"));
        await w.sleep(1000);
        this.shoot(w, "phone-window");
        const found = await page.until("the folder Seed orders", () =>
            page.evaluate(() => {
                const one = [...document.querySelectorAll("[role=option]")].find(
                    (row) => row.querySelector(".words .name")?.innerText.trim() === "Seed orders",
                );
                if (!one) return null;
                const { left, right, top, bottom } = one.getBoundingClientRect();
                return { left, right, top, bottom };
            }),
        );
        await finger.tapAt(...this.middle(found));
        const moved = "Plants/Seed orders/Water plan.md";
        await w.until("the note in Seed orders", () => this.read(w, moved) !== null);
        w.check(this.read(w, Garden.NOTE) === null, "the note is still in Beds");
        const linking = this.read(w, "Beds/North bed.md");
        w.check(
            linking?.includes("[[Plants/Seed orders/Water plan]]"),
            `the link: ${JSON.stringify(linking)}`,
        );
        w.say("a drop on the bar opens the window, and a tap on a folder moves the note");
        await w.sleep(2000);
    }

    // Puts the list at its start.
    start(page) {
        return page.evaluate(() => {
            document.querySelector("section.files [data-scroller]").scrollTop = 0;
        });
    }

    async scroll(w, page, finger) {
        for (const name of ["Plants", "Seasons", "Tools"]) {
            await this.setOpen(page, finger, name, true);
        }
        await this.start(page);
        await w.sleep(1500);
        const at = () =>
            page.evaluate(() => document.querySelector("section.files [data-scroller]").scrollTop);
        const [before, files] = [await at(), this.listing(w)];
        await finger.drag([150, 500], [150, 200], 250);
        await w.sleep(1200);
        w.check(!(await this.menu(page)), "a scroll opened a menu");
        w.check((await this.label(page)) === null, "a scroll started a drag");
        const after = await at();
        w.check(after > before, `the list did not scroll: ${before}, ${after}`);
        w.check(this.listing(w) === files, "a scroll moved a file");
        w.say("a scroll of the list opens no menu and moves nothing");
    }

    // The lines of the system about the field that has the keyboard, and the type of that field.
    field(w) {
        const lines = w.phone.shell("dumpsys", "input_method").split("\n");
        const about = lines.filter((line) => /inputType|EditorInfo|Attribute/.test(line));
        const mark = [/mInputEditorInfo/, /mCurAttribute/, /mCurEditorInfo/]
            .map((one) => lines.findIndex((line) => one.test(line)))
            .find((index) => index >= 0);
        const near = lines.slice(mark ?? 0, mark === undefined ? lines.length : mark + 8);
        const type = near.join("\n").match(/inputType=(?:0x)?([0-9a-fA-F]+)/);
        w.check(type, "the system names no type of the field");
        return { about, type: Number.parseInt(type[1], 16), marked: mark !== undefined };
    }

    record(w, name, seen) {
        const file = path.join(this.folder(), "input-method.txt");
        const head = `# ${name}: inputType 0x${seen.type.toString(16)}`;
        const note = seen.marked ? "" : " (the first one listed)";
        fs.appendFileSync(file, `${head}${note}\n${seen.about.join("\n")}\n`);
        w.say(`${name}: inputType 0x${seen.type.toString(16)}${note}`);
    }

    async typing(w, page, finger) {
        fs.rmSync(path.join(this.folder(), "input-method.txt"), { force: true });
        await this.start(page);
        await w.sleep(800);
        await finger.tap("North bed", "section.files");
        const box = await page.until("the text of the note", () => finger.words("Made up"));
        await finger.tapAt(...this.middle(box));
        await w.until("the keyboard", () => finger.keyboard());
        await w.sleep(1000);
        const note = this.field(w);
        this.record(w, "the text of a note", note);
        const both = MoveFlow.CORRECT | MoveFlow.SENTENCES;
        w.check((note.type & both) === both, `a note has inputType 0x${note.type.toString(16)}`);

        // With Garden closed, the line of the new notebook is in view.
        await page.evaluate(() => {
            document.querySelector("section.files [data-notebook][aria-expanded=true]")?.click();
        });
        await page.invoke("add_repo", { request: { kind: "New", root: null } });
        const fresh = await this.restart(w);
        await fresh.page.until("the app", () =>
            fresh.page.evaluate(() => !!document.querySelector("section.files, .cm-content")),
        );
        // The app can open with the note that was open.
        await w.sleep(1000);
        if (!(await this.list(fresh.page))) w.phone.back();
        await fresh.page.until("the list", () => this.list(fresh.page));
        await fresh.finger.tap("Set up sync", "section.files");
        const address = await fresh.page.until("the field Address", () =>
            fresh.page.evaluate(() => {
                const one = [...document.querySelectorAll('input[aria-label="Address"]')].find(
                    (input) => input.checkVisibility() && !input.closest("[inert]"),
                );
                if (!one) return null;
                const { left, right, top, bottom } = one.getBoundingClientRect();
                return { left, right, top, bottom };
            }),
        );
        await fresh.finger.tapAt(...this.middle(address));
        await w.until("the keyboard", () => fresh.finger.keyboard());
        await w.sleep(1000);
        const other = this.field(w);
        this.record(w, "the address field of Set up sync", other);
        w.check(
            (other.type & both) === 0,
            `the address field has inputType 0x${other.type.toString(16)}`,
        );
    }
}
