import { NoteFiles } from "../lib/NoteFiles.mjs";

export class RelationsFlow {
    name = "relations of a note";

    panel(s) {
        return s.page.getByRole("region", { name: "Relations" });
    }

    button(s) {
        return s.page.getByRole("button", { name: "Note details", exact: true });
    }

    async choose(s, name) {
        await s.page.getByRole("tab", { name, exact: true }).click();
    }

    sentence(s) {
        return s.until("the sentence that links here", async () => {
            const text = (await this.panel(s).innerText()).replace(/\s+/g, " ");
            return (
                text.includes("Hose care") &&
                text.includes("Coil the hose next to the") &&
                text.includes("after use")
            );
        });
    }

    async run(s) {
        const target = "Notes/Water tap.md";
        s.write("garden", target, "The tap by the shed.\n");
        s.write(
            "garden",
            "Notes/Hose care.md",
            "Coil the hose next to the [[Water tap]] after use.\n",
        );
        await s.page.waitForTimeout(1000);
        const root = s.repos.garden.root;
        const before = NoteFiles.read(root);
        await s.size([1440, 900]);
        await s.openNote("garden", target);
        await this.choose(s, "Relations");
        await this.sentence(s);
        await s.shot("relations");

        await s.size([1180, 820]);
        await s.until("no panel", async () => (await this.panel(s).count()) === 0);
        await this.button(s).click();
        await this.sentence(s);
        await s.shot("relations-narrow");
        await s.page.keyboard.press("Escape");
        await s.until("the panel closed", async () => (await this.panel(s).count()) === 0);

        await s.size([1440, 900]);
        await this.sentence(s);
        await this.choose(s, "Info");
        await s.size(null);
        const changed = NoteFiles.changed(before, NoteFiles.read(root));
        s.check(changed.length === 0, `note files changed: ${changed}`);
    }
}
