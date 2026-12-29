export class TrashFlow {
    name = "delete and restore";

    async remove(s, relative) {
        const row = await s.row(relative);
        await row.focus();
        await s.page.keyboard.press("Delete");
        await s.answer("Delete note");
        await s.until("the note gone", () => s.read("garden", relative) === null);
    }

    async run(s) {
        await s.useRepo("garden");
        const relative = "Plants/Mint.md";
        const text = s.read("garden", relative);
        await this.remove(s, relative);
        await s.page.getByRole("button", { name: "Undo" }).click();
        await s.until("the note back after Undo", () => s.read("garden", relative) === text);

        await this.remove(s, relative);
        await (await s.row("Welcome.md")).click();
        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        await s.page.getByRole("button", { name: "More for garden" }).click();
        await s.page.getByRole("menuitem", { name: "Sync history" }).click();
        await s.page.getByRole("heading", { name: "Deleted files" }).waitFor();
        const item = s.page.locator(`li[title="${relative}"]`);
        await item.getByRole("button", { name: "Bring back" }).first().click();
        await s.until("the note back from the history", () => s.read("garden", relative) === text);
        await s.shot("history");
    }
}
