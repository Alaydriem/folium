import fs from "node:fs";
import { SetFlow } from "./SetFlow.mjs";

// Several artifacts are picked and then deleted, moved and found in Files, on a computer and at
// the width of a phone.
export class SelectionFlow {
    name = "select several artifacts";

    static FOLDER = "Tally";
    static TARGET = "Shelf";
    static PHONE = [390, 844];

    screen(s) {
        return s.page.locator(".screen:not([hidden])");
    }

    cards(s) {
        return this.screen(s).locator(".artifact-card");
    }

    bar(s) {
        return s.page.getByRole("toolbar", { name: "Selected artifacts" });
    }

    card(s, name, folder) {
        return this.screen(s).getByRole("button", { name: `${name}, ${folder}`, exact: true });
    }

    item(s, name) {
        return s.page.getByRole("menuitem", { name, exact: true });
    }

    files(s) {
        for (let at = 10; at < 40; at++) {
            s.write(
                "garden",
                `${SelectionFlow.FOLDER}/tally-${at}.html`,
                `<!doctype html><title>Tally ${at}</title><p>Bed ${at}: beans.</p>\n`,
            );
        }
        s.write("garden", `${SelectionFlow.TARGET}/label.md`, "A shelf for tallies.\n");
    }

    async library(s, words) {
        await this.screen(s).getByPlaceholder(SetFlow.FILTER).fill(words);
    }

    // The names of the first cards of the folder, which the order of the list decides. A file
    // that moved away is in the list too.
    async first(s, count) {
        await s.until("the cards", async () => (await this.cards(s).count()) >= count + 2);
        const labels = await this.cards(s).evaluateAll((all) =>
            all.map((card) => card.getAttribute("aria-label")),
        );
        return labels
            .filter((label) => label.endsWith(`, ${SelectionFlow.FOLDER}`))
            .slice(0, count)
            .map((label) => label.split(",")[0]);
    }

    async pick(s, names, phone) {
        for (const [at, name] of names.entries()) {
            const card = this.card(s, name, SelectionFlow.FOLDER);
            if (!phone) await card.click({ modifiers: ["Control"] });
            else if (at > 0) await card.click();
            else {
                await card.click({ button: "right" });
                await s.page.getByRole("menuitem", { name: /^Select/ }).click();
            }
        }
        await s.until(`${names.length} selected`, async () =>
            (await this.bar(s).innerText()).includes(`${names.length} selected`),
        );
    }

    // At every place of the list, the point in the middle of Delete belongs to Delete.
    async uncovered(s) {
        const scroller = this.screen(s).locator(".scroll");
        const button = this.bar(s).getByRole("button", { name: "Delete" });
        for (let top = 0; top <= 640; top += 40) {
            await scroller.evaluate((el, y) => (el.scrollTop = y), top);
            await s.page.waitForTimeout(40);
            const holds = await button.evaluate((el) => {
                const box = el.getBoundingClientRect();
                const x = box.left + box.width / 2;
                const y = box.top + box.height / 2;
                return el.contains(document.elementFromPoint(x, y));
            });
            s.check(holds, `something lies over Delete with the list at ${top} px`);
        }
        await scroller.evaluate((el) => (el.scrollTop = 0));
        await s.page.waitForTimeout(200);
    }

    there(s, folder, name) {
        return s.read("garden", `${folder}/${name}.html`) !== null;
    }

    async act(s, phone) {
        const at = phone ? "phone" : "computer";
        await this.library(s, "tally-");
        const three = await this.first(s, 3);
        await this.pick(s, three, phone);
        // The message of the step before lies over the bar of a phone until it goes.
        await s.page.locator(".folium-toast.is-on").waitFor({ state: "detached", timeout: 30000 });
        await s.page.waitForTimeout(400);
        await this.uncovered(s);
        await s.shot(`select-${at}-3`);

        await this.card(s, three[0], SelectionFlow.FOLDER).click({ button: "right" });
        await this.item(s, "Delete").waitFor();
        await s.page.waitForTimeout(300);
        await s.shot(`select-${at}-menu`);
        await s.page.keyboard.press("Escape");

        await this.bar(s).getByRole("button", { name: "Delete" }).click();
        await s.page.getByText("Delete 3 artifacts?").waitFor();
        await s.page.waitForTimeout(300);
        await s.shot(`select-${at}-question`);
        await s.answer("Delete 3 artifacts");
        await s.until("the 3 gone", () =>
            three.every((name) => !this.there(s, SelectionFlow.FOLDER, name)),
        );
        await s.page.getByRole("button", { name: "Undo" }).click();
        await s.until("the 3 back after one Undo", () =>
            three.every((name) => this.there(s, SelectionFlow.FOLDER, name)),
        );

        await s.page.waitForTimeout(600);
        const two = await this.first(s, 2);
        await this.pick(s, two, phone);
        await this.bar(s).getByRole("button", { name: "Move" }).click();
        await s.page
            .getByRole("dialog")
            .filter({ has: s.page.getByRole("listbox", { name: "Folders" }) })
            .getByRole("option")
            .filter({ hasText: SelectionFlow.TARGET })
            .first()
            .click();
        await s.until("the 2 moved", () =>
            two.every(
                (name) =>
                    this.there(s, SelectionFlow.TARGET, name) &&
                    !this.there(s, SelectionFlow.FOLDER, name),
            ),
        );

        const moved = two[0];
        await this.library(s, moved);
        await this.card(s, moved, SelectionFlow.TARGET).click({ button: "right" });
        await this.item(s, "Open its folder").click();
        const path = `${SelectionFlow.TARGET}/${moved}.html`;
        const row = s.page.locator(`[data-path="${path}"]`);
        await s.page
            .locator(`[data-path="${path}"]:is([aria-selected="true"], [aria-current="page"])`)
            .waitFor();
        s.check((await row.count()) === 1, `one row for ${path}`);
        await s.shot(`select-${at}-folder`);
        s.note(
            `${at}: 3 picked, Delete never covered, one Undo, 2 moved, the file marked in Files`,
        );
    }

    async run(s) {
        this.files(s);
        await s.page.waitForTimeout(1000);
        await s.useRepo("garden");
        // With one notebook in view the cards do not name it, and the folders have their button.
        await s.notebook("shed", false);
        await s.view("Artifacts");
        await new SetFlow().allFolders(s);
        await this.act(s, false);

        await s.view("Artifacts");
        await this.library(s, "");
        await s.size(SelectionFlow.PHONE);
        await s.page.waitForTimeout(800);
        await this.act(s, true);
        await s.size(null);

        for (const folder of [SelectionFlow.FOLDER, SelectionFlow.TARGET]) {
            fs.rmSync(s.file("garden", folder), { recursive: true, force: true });
        }
    }
}
