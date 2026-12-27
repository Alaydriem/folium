import { Finger } from "./Finger.mjs";

// The sheet with the details of a note: Back closes only the sheet, and a link in it opens a note.
export class DetailsFlow {
    name = "note details";

    async run(w) {
        w.server.write("Plan.md", "# Plan\n\nSee [[Seeds]] first.\n");
        const page = await w.phone.page();
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await page.press("Plan");
        const finger = new Finger(w, page);
        await page.until("the note", async () => (await page.text()).includes("first."));

        await this.open(page, finger);
        const text = await this.panel(page);
        for (const part of ["Created", "Updated", "Words", "Characters", "Lines", "Reading time"]) {
            w.check(text.includes(part), `not in the sheet: ${part}`);
        }
        w.check(text.includes("Seeds"), "the linked note is not in the sheet");
        await w.sleep(600);
        w.picture("details-sheet");

        w.phone.back();
        await page.until("no sheet", async () => (await this.panel(page)) === null);
        w.check(w.phone.shown(), "Back left Folium");
        w.check((await page.text()).includes("first."), "Back left the note");
        w.say("Back closes only the sheet");

        await this.open(page, finger);
        await finger.tap("Seeds");
        await page.until("the linked note", async () => (await page.text()).includes("Peas"));
        w.check((await this.panel(page)) === null, "the sheet is still open");
        w.picture("details-linked-note");
        w.say("the link closes the sheet and opens the note");
        w.sound();
    }

    async open(page, finger) {
        await finger.tap("Note details");
        await page.until("the dates in the sheet", async () =>
            /Created\s+\S/.test((await this.panel(page)) ?? ""),
        );
    }

    // What the sheet says, or null when it is closed.
    panel(page) {
        return page.evaluate(() => {
            const all = [...document.querySelectorAll(".note-panel")];
            return all.find((one) => one.checkVisibility())?.innerText ?? null;
        });
    }
}
