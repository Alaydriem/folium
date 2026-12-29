import { Finger } from "./Finger.mjs";

// Drags sheets away by touch: from the top strip, from the content, and not when it scrolls.
export class SheetFlow {
    name = "sheet";

    // How far a finger travels, which is past what dismisses a sheet.
    static TRAVEL = 320;

    async run(w) {
        const page = await w.phone.page();
        const finger = new Finger(w, page);
        const failed = [];
        const cases = [
            ["beside the bar", () => this.top(w, page, finger, false)],
            ["top strip, content scrolled", () => this.top(w, page, finger, true)],
            ["a row, content at its top", () => this.row(w, page, finger)],
            ["drag up in the content scrolls", () => this.up(w, page, finger)],
            ["menu sheet, beside the bar", () => this.menu(w, page, finger)],
        ];
        for (const [what, run] of cases) {
            try {
                await run();
                w.say(`ok: ${what}`);
            } catch (error) {
                failed.push(what);
                w.say(`not ok: ${what}: ${error.message}`);
                await this.close(page);
            }
        }
        w.check(failed.length === 0, `not ok: ${failed.join("; ")}`);
        w.sound();
    }

    // The box and the scroll of the sheet that shows, or null.
    sheet(page) {
        return page.evaluate(() => {
            const one = document.querySelector("[role=dialog]");
            if (!one) return null;
            const { left, right, top, bottom } = one.getBoundingClientRect();
            return { left, right, top, bottom, scrolled: one.scrollTop };
        });
    }

    // The sheet after it has stopped moving.
    async still(page) {
        let last = "";
        return page.until("a sheet that stands still", async () => {
            const now = await this.sheet(page);
            const same = now && JSON.stringify(now) === last;
            last = JSON.stringify(now);
            return same && now;
        });
    }

    async close(page) {
        await page.evaluate(() => document.querySelector("[data-scrim]")?.click());
        await page.until("no sheet", async () => !(await this.sheet(page)));
    }

    // Makes the sheet longer than the screen, with a made-up filler at its end.
    async fill(page, scrolled) {
        await page.evaluate((top) => {
            const one = document.querySelector("[role=dialog]");
            const filler = document.createElement("div");
            filler.style.flex = "none";
            filler.style.height = "1600px";
            one.append(filler);
            one.scrollTop = top;
        }, scrolled);
        return this.still(page);
    }

    // The sheet of the menu of a notebook, after a long press on its row.
    async notebooks(page, finger) {
        const at = await page.until("the row of the notebook", () =>
            page.evaluate(() => {
                const row = document.querySelector("section.files [data-notebook]");
                if (!row) return null;
                const { left, right, top, bottom } = row.getBoundingClientRect();
                return [(left + right) / 2, (top + bottom) / 2];
            }),
        );
        await finger.drag(at, at, 900);
        return this.still(page);
    }

    async gone(page) {
        await page.until("the sheet closed", async () => !(await this.sheet(page)), 4000);
    }

    async top(w, page, finger, scrolled) {
        let box = await this.notebooks(page, finger);
        if (scrolled) box = await this.fill(page, 300);
        // Higher up the bar is under the status bar, and Android takes the drag.
        w.check(box.top >= 44, `the sheet begins at ${box.top}`);
        const x = box.left + (box.right - box.left) * 0.15;
        const y = box.top + 30;
        await finger.drag([x, y], [x, y + SheetFlow.TRAVEL], 300);
        await this.gone(page);
    }

    async row(w, page, finger) {
        await this.notebooks(page, finger);
        await this.fill(page, 0);
        const at = await page.evaluate(() => {
            const row = document.querySelector("[role=dialog] [role=menuitem]");
            const { left, right, top, bottom } = row.getBoundingClientRect();
            return [(left + right) / 2, (top + bottom) / 2];
        });
        await finger.drag(at, [at[0], at[1] + SheetFlow.TRAVEL], 300);
        await this.gone(page);
    }

    async up(w, page, finger) {
        await this.notebooks(page, finger);
        const box = await this.fill(page, 0);
        const x = (box.left + box.right) / 2;
        const y = box.top + 200;
        await finger.drag([x, y], [x, y - 150], 300);
        await page.until(
            "a scrolled sheet",
            async () => (await this.sheet(page))?.scrolled > 40,
            4000,
        );
        await this.close(page);
    }

    async menu(w, page, finger) {
        const closed = await page.evaluate(
            () => document.querySelector("section.files [data-notebook]")?.ariaExpanded === "false",
        );
        if (closed) await page.press(w.repo.name);
        const row = await page.until("the row of Beds", () => finger.control("Beds"));
        const at = [(row.left + row.right) / 2, (row.top + row.bottom) / 2];
        await finger.drag(at, at, 900);
        const box = await this.still(page);
        const x = box.left + (box.right - box.left) * 0.15;
        await finger.drag([x, box.top + 14], [x, box.top + 14 + SheetFlow.TRAVEL], 300);
        await this.gone(page);
    }
}
