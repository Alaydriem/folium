import { Finger } from "./Finger.mjs";
import { Fingers } from "./Fingers.mjs";
import { GraphPicture } from "./GraphPicture.mjs";

// The graph of three notebooks under two real fingers: a pinch that starts on folder circles
// zooms, one tap goes into a folder or opens a note with no links, and Back leads up again.
export class GraphFlow {
    name = "graph";

    async run(w) {
        const made = new GraphPicture(w, await w.phone.page());
        await made.notebooks();
        // A new start reads all the notebooks.
        w.phone.leavePage();
        w.phone.shell("am", "force-stop", w.phone.package);
        w.phone.open();
        await w.sleep(3000);
        const page = await w.phone.page();
        const picture = new GraphPicture(w, page);
        const fingers = new Fingers(w, page);
        await picture.listen();
        await page.press("Graph");
        await picture.rest();
        w.picture("start");
        await this.pinches(w, page, picture, fingers);
        await this.color(w, page, picture, fingers);
        await this.holds(w, page, picture);
        await this.inside(w, page, picture, fingers);
        w.sound();
    }

    async whole(page, picture) {
        await page.press("Map");
        await picture.rest();
    }

    async pinches(w, page, picture, fingers) {
        const trials = [
            ["on two circles", "Trees", {}],
            ["one finger rests on a circle", null, { wait: 350 }],
            ["one finger drifts on a circle", null, { drift: 8 }],
        ];
        for (const [what, second, options] of trials) {
            await this.whole(page, picture);
            const before = await picture.names();
            const one = await picture.circle("Beds");
            const two = second ? await picture.circle(second) : [200, one[1] + 230];
            await fingers.pinch(one, two, options);
            const after = await picture.names();
            const grown = (a, b) =>
                GraphPicture.apart(after, a, b) / GraphPicture.apart(before, a, b);
            const zoom = grown("Trees", "Paint");
            w.check(zoom > 1.2, `a pinch ${what} zoomed ${zoom.toFixed(2)}`);
            const moved = Math.abs(grown("Beds", "Trees") / zoom - 1);
            w.check(moved < 0.03, `a pinch ${what} left a circle moved by ${moved.toFixed(2)}`);
            w.say(`a pinch ${what}: ${zoom.toFixed(2)} times larger, no circle moved`);
            if (second) {
                await picture.rest();
                w.picture("pinched");
            }
            w.check(!(await this.menu(page)), `a pinch ${what} opened a menu`);
        }
        const layout = await page.invoke("get_graph_layout", { repo_id: w.repo.id });
        w.check(layout.placed.length === 0, `a pinch saved ${layout.placed.length} places`);
    }

    menu(page) {
        return page.evaluate(() => !!document.querySelector("[role^=menuitem]"));
    }

    async close(w, page) {
        w.phone.back();
        await page.until("no menu", async () => !(await this.menu(page)));
        await w.sleep(500);
    }

    // The folder colors show when the circle of their notebook is wide enough for them. A tap
    // on one that lies over no circle still opens its menu.
    async color(w, page, picture, fingers) {
        const buttons = "[aria-label^='Folder colors of'] button";
        await this.whole(page, picture);
        const early = await picture.box(buttons);
        w.check(!early.length, `colors wider than their circle: ${early.map((one) => one.text)}`);
        const trees = await picture.circle("Trees");
        await fingers.pinch(trees, [200, trees[1] + 130], { spread: 90 });
        await picture.rest();
        const names = await picture.names();
        const circles = ["Beds", "Tools", "Paint", "Wood", "Trees", "Harvest"].map((name) => [
            names[name][0],
            names[name][1] + 8,
        ]);
        const [width, height] = await page.evaluate(() => [innerWidth, innerHeight]);
        const colors = await picture.box(buttons);
        const free = colors
            .filter(({ text }) => text !== "Other folders")
            .map(({ left, right, top, bottom }) => [(left + right) / 2, (top + bottom) / 2])
            .find(
                ([x, y]) =>
                    x > 0 &&
                    x < width &&
                    y > 140 &&
                    y < height - 110 &&
                    circles.every(([cx, cy]) => Math.hypot(x - cx, y - cy) > 50),
            );
        w.check(free, `no folder color to tap, of ${colors.map((one) => one.text)}`);
        await fingers.tap(free);
        w.check(await this.menu(page), "a tap on a folder color opened no menu");
        w.check(/leave out of the graph/i.test(await page.text()), "not the menu of a color");
        w.say("a tap on a folder color opens its menu");
        await this.close(w, page);
    }

    // Android's own touch, so that its long press takes part.
    async holds(w, page, picture) {
        await this.whole(page, picture);
        const at = await picture.circle("Trees");
        await new Finger(w, page).drag(at, at, 900);
        await w.sleep(800);
        w.check(await this.menu(page), "a long press opened no menu");
        w.check(!(await page.editing()), "a long press opened a note");
        w.check(/leave out of the graph/i.test(await page.text()), "not the menu of a folder");
        w.say("a long press on a circle opens its menu");
        await this.close(w, page);
    }

    async inside(w, page, picture, fingers) {
        const has = (...wanted) =>
            page.until(`on the picture: ${wanted}`, async () => {
                const names = await picture.names();
                return wanted.every((name) => names[name]);
            });
        await this.whole(page, picture);
        const names = await picture.names();
        const small = GraphPicture.apart(names, "Beds", "Tools");
        await fingers.tap(await picture.circle("Tools"), 8);
        await has("Water", "Rake");
        const layout = await page.invoke("get_graph_layout", { repo_id: w.repo.id });
        w.check(layout.placed.length === 0, `a tap saved ${layout.placed.length} places`);
        await picture.rest();
        const inner = await picture.names();
        const large = GraphPicture.apart(inner, "Water", "Rake");
        w.check(large > small, `inside is not larger: ${large} and ${small}`);
        w.check(!/go inside/i.test(await page.text()), "a second button to go inside");
        w.say("a tap that slides 8 px on a folder circle shows its inside, and saves no place");
        w.picture("inside");

        await fingers.tap(await picture.circle("Water"));
        await has("Barrel");
        await picture.rest();
        const before = await picture.names();
        const [x, y] = before.Barrel;
        await fingers.tap([x, y - 20]);
        await page.until("the note", () => page.editing());
        w.say("one tap on a note with no links opens it");
        w.phone.back();
        await has("Barrel");
        await picture.rest();
        const again = await picture.names();
        const off = Math.hypot(again.Barrel[0] - x, again.Barrel[1] - y);
        w.check(off < 3, `the graph moved by ${off.toFixed(1)} px`);
        w.say("Back shows the graph at the same place");

        const back = async (...wanted) => {
            w.phone.back();
            await has(...wanted);
            await picture.rest();
        };
        const inNotebook = async () => !Object.keys(await picture.names()).includes("Paint");
        const all = ["Beds", "Tools", "Paint", "Trees"];
        // One Back for each tap in: the last one leads to all notebooks.
        await back("Water", "Rake");
        w.check(await inNotebook(), "Back left the notebook");
        await back(...all);
        w.say("each Back undoes one tap, up to all notebooks");

        // A tap from inside a notebook goes back to that notebook.
        await fingers.tap(await picture.circle("Tools"));
        await has("Water", "Rake");
        await page.evaluate(() =>
            document.querySelector("nav[aria-label='Folder of the map'] button").click(),
        );
        await has("Beds", "Tools");
        await picture.rest();
        await fingers.tap(await picture.circle("Tools"));
        await has("Water", "Rake");
        await picture.rest();
        await back("Beds", "Tools");
        w.check(await inNotebook(), "Back left the notebook");
        await back(...all);
        w.say("a tap from inside a notebook goes back to that notebook");
    }
}
