import { Fingers } from "./Fingers.mjs";
import { GraphPicture } from "./GraphPicture.mjs";

// Puts a circle of the graph somewhere else by touch, resets the layout, and takes that back.
export class ResetFlow {
    name = "reset layout";

    async run(w) {
        await new GraphPicture(w, await w.phone.page()).notebooks();
        // A new start reads all the notebooks.
        w.phone.leavePage();
        w.phone.shell("am", "force-stop", w.phone.package);
        w.phone.open();
        await w.sleep(3000);
        const page = await w.phone.page();
        const picture = new GraphPicture(w, page);
        await picture.listen();
        await page.press("Graph");
        await picture.rest();
        const places = async () => {
            const layout = await page.invoke("get_graph_layout", { repo_id: w.repo.id });
            return JSON.stringify(layout.placed);
        };
        w.check((await places()) === "[]", "places before the first touch");
        await new Fingers(w, page).tap(await picture.circle("Tools"), 45);
        await page.until("a saved place", async () => (await places()) !== "[]");
        await picture.rest();
        const moved = await places();
        w.picture("reset-moved");

        await page.press("Reset layout");
        await page.until("no places", async () => (await places()) === "[]");
        await w.sleep(700);
        w.picture("reset-done");
        await page.press("Undo");
        await page.until("the places again", async () => (await places()) === moved);
        w.say("Reset layout lets go of the places, and Undo gives them back");
        w.sound();
    }
}
