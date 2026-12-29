import { Fingers } from "./Fingers.mjs";
import { GraphPicture } from "./GraphPicture.mjs";

// Two taps on a note with links, the steps that keep the picture, a circle that is dragged, and
// the Select button of the artifacts.
export class ChooseFlow {
    name = "choose";

    static PAGES = ["Bed plan", "Seed list", "Water plan"];

    async run(w) {
        const first = await w.phone.page();
        const make = (name) =>
            first.invoke("create_note", { repo_id: w.repo.id, folder: null, name });
        for (const name of ["Compost", "Leaf pile", "Lonely stone"]) await make(name);
        await first.invoke("append_link", {
            repo_id: w.repo.id,
            path: "Compost.md",
            target: "Leaf pile.md",
        });
        for (const name of ChooseFlow.PAGES) {
            w.server.write(`${name}.html`, `<h1>${name}</h1><p>Made up.</p>`);
        }
        await first.invoke("sync_now", { repo_id: w.repo.id });
        w.phone.leavePage();
        w.phone.shell("am", "force-stop", w.phone.package);
        w.phone.open();
        await w.sleep(3000);
        const page = await w.phone.page();
        await this.taps(w, page);
        await this.select(w, page);
        w.sound();
    }

    async taps(w, page) {
        const picture = new GraphPicture(w, page);
        const fingers = new Fingers(w, page);
        await picture.listen();
        await page.press("Graph");
        await picture.rest();
        const note = async (name) => {
            const [x, y] = (await picture.names())[name];
            return [x, y - 18];
        };
        const card = () => page.evaluate(() => !!document.querySelector(".note-card"));

        await fingers.tap(await note("Compost"));
        w.check(!(await page.editing()), "the first tap opened a note with links");
        w.check(!(await card()), "a card covers the graph");
        await picture.rest();
        w.picture("chosen");
        await fingers.tap(await note("Compost"));
        await page.until("the note", () => page.editing());
        w.say("a note with links: the first tap shows its lines, the second one opens it");
        w.phone.back();
        await picture.rest();

        await page.press("1 step");
        await picture.rest();
        w.picture("one-step");
        const before = (await picture.names()).Compost;
        await page.press("2 steps");
        await picture.rest();
        const after = (await picture.names()).Compost;
        const off = Math.hypot(before[0] - after[0], before[1] - after[1]);
        w.check(off < 3, `the chosen note moved by ${off.toFixed(1)} px`);
        w.say("the chosen note stays where it is from 1 step to 2 steps");

        await page.press("Map");
        await picture.rest();
        w.check(!(await card()), "a card is on the map");
        await fingers.tap(await note("Lonely stone"));
        await page.until("the note", () => page.editing());
        w.say("a note with no links opens with the first tap");
        w.phone.back();
        await picture.rest();

        const [x, y] = await note("Leaf pile");
        const home = (await picture.names()).Compost;
        await fingers.send("touchStart", [[x, y]]);
        let most = 0;
        for (let step = 1; step <= 12; step++) {
            await fingers.send("touchMove", [[x, y + step * 8]]);
            await w.sleep(40);
            const now = (await picture.names()).Compost;
            most = Math.max(most, Math.hypot(now[0] - home[0], now[1] - home[1]));
        }
        w.picture("dragged");
        await fingers.send("touchEnd", []);
        await picture.rest();
        const rest = (await picture.names()).Compost;
        const left = Math.hypot(rest[0] - home[0], rest[1] - home[1]);
        w.check(most > 2, `the linked note gave way by ${most.toFixed(1)} px only`);
        w.check(left < 2, `the linked note rests ${left.toFixed(1)} px from its place`);
        w.say(`the linked note gave way by ${most.toFixed(0)} px and came back`);
    }

    async select(w, page) {
        await page.press("Artifacts");
        await page.until("the pages", async () => (await page.text()).includes("Water plan"));
        await w.sleep(1500);
        w.picture("artifacts");
        await page.press("Select");
        await page.until("the bar", async () => (await page.text()).includes("0 selected"));
        const tap = (name) =>
            page.evaluate((wanted) => {
                [...document.querySelectorAll(".artifact-card")]
                    .find((one) => one.textContent.includes(wanted))
                    .click();
            }, name);
        await tap("Bed plan");
        await tap("Seed list");
        await page.until("two picked", async () => (await page.text()).includes("2 selected"));
        await w.sleep(500);
        w.picture("selected");
        w.phone.back();
        await page.until("no bar", async () => !(await page.text()).includes("selected"));
        w.check((await page.text()).includes("Water plan"), "Back left the artifacts");
        w.say("Select picks two pages, and Back ends it on the same page");
    }
}
