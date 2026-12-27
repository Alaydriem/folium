import { NoteFiles } from "../lib/NoteFiles.mjs";

export class PinFlow {
    name = "pin a note";

    pinned(s, title) {
        return s
            .sidebar()
            .getByRole("group", { name: "Pinned" })
            .getByRole("button", { name: title, exact: true });
    }

    async run(s) {
        const from = "Notes/Pin me.md";
        const to = "Notes/Pinned seeds.md";
        s.write("garden", from, "A note to pin.\n");
        await s.page.waitForTimeout(1000);
        const root = s.repos.garden.root;
        const before = NoteFiles.read(root);
        await s.useRepo("garden");
        await s.menu(await s.row(from), "Pin");
        await s.until("the pin", () => this.pinned(s, "Pin me").isVisible());

        await s.restart();
        await s.reset();
        await s.useRepo("garden");
        await s.until("the pin after a restart", () => this.pinned(s, "Pin me").isVisible());

        await (await s.row(from)).focus();
        await s.page.keyboard.press("F2");
        await s.dialog().locator("input").fill("Pinned seeds");
        await s.answer("Rename note");
        await s.until("the pin with the new name", () =>
            this.pinned(s, "Pinned seeds").isVisible(),
        );
        s.check((await this.pinned(s, "Pin me").count()) === 0, "the old name is still pinned");
        await s.shot("pin");
        const moved = new Map(before);
        moved.set(to, moved.get(from));
        moved.delete(from);
        let changed = NoteFiles.changed(moved, NoteFiles.read(root));
        s.check(changed.length === 0, `note files changed by pin and rename: ${changed}`);

        await (await s.row(to)).focus();
        await s.page.keyboard.press("Delete");
        await s.answer("Delete note");
        await s.until("the note gone", () => s.read("garden", to) === null);
        await s.until(
            "no pin of the deleted note",
            async () => (await this.pinned(s, "Pinned seeds").count()) === 0,
        );
        moved.delete(to);
        changed = NoteFiles.changed(moved, NoteFiles.read(root));
        s.check(changed.length === 0, `note files changed by the delete: ${changed}`);
    }
}
