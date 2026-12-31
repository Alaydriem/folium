import fs from "node:fs";
import path from "node:path";
import { GraphDots } from "../lib/GraphDots.mjs";
import { NoteFiles } from "../lib/NoteFiles.mjs";

export class FolderLookFlow {
    name = "folder icon and color";

    // The two notes of the folder "Tools".
    static NOTES = 2;

    // The dots of the graph, once the picture is at rest.
    async dots(s) {
        await s.view("Graph");
        await s.page.getByRole("button", { name: "All notes" }).click();
        await s.page.locator(".screen:not([hidden]) div.pane canvas").waitFor();
        let last = "";
        const found = await s.until(
            "a graph at rest",
            async () => {
                await s.page.waitForTimeout(1500);
                const now = await GraphDots.count(s.page, ["leaf", "plum"]);
                const same = JSON.stringify(now) === last;
                last = JSON.stringify(now);
                return same && now.leaf + now.plum > 0 ? now : null;
            },
            30000,
        );
        return found;
    }

    // The drawing of the icon of a folder row and its color.
    async icon(s) {
        const row = await s.row("Tools");
        return row.locator("svg").evaluate((svg) => ({
            path: svg.querySelector("path").getAttribute("d"),
            color: getComputedStyle(svg).color,
        }));
    }

    async picker(s) {
        await s.menu(await s.row("Tools"), "Icon and color");
        return s.page.getByRole("dialog", { name: "Tools" });
    }

    choice(picker, name) {
        return picker.getByRole("button", { name, exact: true });
    }

    // Hidden also after a restart, and back at the end.
    async hide(s) {
        // The page is another one after the restart.
        const list = () => s.page.getByRole("tree", { name: "Files" });
        const folder = () => list().locator('[data-path="Tools"]');
        await s.menu(await s.row("Tools"), "Hide from the list");
        await list().getByText("1 folder hidden").waitFor();
        s.check((await folder().count()) === 0, "a hidden folder is in the list");
        await s.shot("folder-hidden");
        await s.restart();
        await s.reset();
        await s.useRepo("shed");
        await list().getByRole("button", { name: "Show 1 folder", exact: true }).click();
        await folder().waitFor();
        await s.shot("folder-hidden-shown");
        await s.menu(folder(), "Show in the list");
        await list().getByText("1 hidden folder").waitFor({ state: "detached" });
    }

    async run(s) {
        const root = s.repos.shed.root;
        // There are five colors for folders. With a sixth folder two of them share one.
        fs.rmSync(path.join(root, "Orchard"), { recursive: true, force: true });
        await s.useRepo("shed");
        // The dots that are counted are those of one notebook.
        await s.notebook("garden", false);
        const before = NoteFiles.read(root);
        const dots = await this.dots(s);
        await s.reset();
        await s.useRepo("shed");
        const plain = await this.icon(s);

        let picker = await this.picker(s);
        await this.choice(picker, "plant").click();
        await this.choice(picker, "Leaf").click();
        await s.until(
            "the chosen icon and color",
            async () =>
                (await this.choice(picker, "plant").getAttribute("aria-pressed")) === "true" &&
                (await this.choice(picker, "Leaf").getAttribute("aria-pressed")) === "true",
        );
        await s.page.keyboard.press("Escape");
        const chosen = await s.until("the new icon on the row", async () => {
            const now = await this.icon(s);
            return now.path !== plain.path && now.color !== plain.color ? now : null;
        });

        await s.restart();
        await s.reset();
        await s.useRepo("shed");
        await s.until("the same icon after a restart", async () => {
            return JSON.stringify(await this.icon(s)) === JSON.stringify(chosen);
        });
        picker = await this.picker(s);
        const kept = await this.choice(picker, "Leaf").getAttribute("aria-pressed");
        s.check(kept === "true", "the picker does not show the color after a restart");
        await s.shot("folder-look");
        await s.page.keyboard.press("Escape");

        await this.hide(s);

        const after = await this.dots(s);
        await s.shot("folder-look-graph");
        // Only the notes of the folder have the chosen color: the folder that had it takes another.
        s.check(
            dots.leaf !== FolderLookFlow.NOTES && after.leaf === FolderLookFlow.NOTES,
            `dots before ${JSON.stringify(dots)}, after ${JSON.stringify(after)}`,
        );
        const changed = NoteFiles.changed(before, NoteFiles.read(root));
        s.check(changed.length === 0, `note files changed: ${changed}`);
    }
}
