import { Finger } from "./Finger.mjs";

// The history of a note by touch: the list, one version, the way back, and bringing it back.
export class VersionsFlow {
    name = "history of a note";

    async run(w) {
        const older = "# Greenhouse\n\nThe glass holds the heat all evening.\n";
        const newer = "# Greenhouse\n\nThe glass holds the heat until midnight.\n\nWater early.\n";
        const page = await w.phone.page();
        for (const text of [older, newer]) {
            w.server.write("Greenhouse.md", text);
            await page.invoke("sync_now", { repo_id: w.repo.id });
        }
        await w.file("Greenhouse");
        const finger = new Finger(w, page);
        const words = () => page.text();
        await page.until("the note", async () => (await words()).includes("until midnight"));

        await finger.tap("More");
        await page.until("the menu", async () => (await words()).includes("History"));
        await w.sleep(400);
        w.check(!(await words()).includes("Sync history"), "the menu still has Sync history");
        await page.press("History");
        await page.until("two versions", async () => (await this.rows(page)).length === 2);
        w.say((await this.rows(page)).join(" | "));
        await w.sleep(600);
        w.picture("phone-list");

        await this.choose(page, 1);
        await page.until("the first version", async () => (await words()).includes("all evening"));
        w.phone.back();
        await page.until("the list again", async () => (await this.rows(page)).length === 2);
        w.check(w.phone.shown(), "Back left Folium");

        await this.choose(page, 0);
        await page.until("the marks", async () =>
            (await this.marks(page, "ins")).includes("midnight"),
        );
        w.check(
            (await this.marks(page, "del")).includes("all evening"),
            "nothing is marked removed",
        );
        await w.sleep(600);
        w.picture("phone-version");
        w.phone.back();
        await page.until("the list once more", async () => (await this.rows(page)).length === 2);

        await this.choose(page, 1);
        await page.press("Bring back this version");
        await page.until("the message", async () => (await words()).includes("is back."));
        await page.until("the older text", async () => (await words()).includes("all evening"));
        await w.sleep(400);
        w.picture("phone-undo");
        await page.press("Undo");
        await page.until("the newer text", async () => (await words()).includes("until midnight"));
        w.say("a version came back, and Undo gave the newer text back");
        w.sound();
    }

    rows(page) {
        return page.evaluate(() =>
            [...document.querySelectorAll('ul[aria-label="Versions"] button')]
                .filter((one) => one.checkVisibility())
                .map((one) => one.innerText.replaceAll("\n", ", ")),
        );
    }

    choose(page, at) {
        return page.evaluate(
            (index) => document.querySelectorAll('ul[aria-label="Versions"] button')[index].click(),
            at,
        );
    }

    marks(page, tag) {
        return page.evaluate(
            (name) =>
                [...document.querySelectorAll(name)]
                    .filter((one) => one.checkVisibility())
                    .map((one) => one.innerText)
                    .join(""),
            tag,
        );
    }
}
