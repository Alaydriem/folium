export class SearchFlow {
    name = "search all repos";

    async run(s) {
        s.write("garden", "Notes/Find one.md", "The word quillwort is here.\n");
        s.write("shed", "Notes/Find two.md", "Another quillwort, in the other repo.\n");
        await s.page.waitForTimeout(1000);
        await s.useRepo("garden");
        await s.page.keyboard.press("Control+Shift+F");
        const field = s.page.getByPlaceholder("Search notes and artifacts");
        await field.waitFor();
        await s.page.getByText("All repos", { exact: true }).last().click();
        await field.fill("quillwort");
        const results = s.page.getByRole("listbox", { name: "Results" });
        await s.until("hits from both repos", async () => {
            const text = await results.innerText();
            return text.includes("Find one") && text.includes("Find two");
        });
        await s.shot("search");
        await results
            .getByRole("option", { name: /Find two/ })
            .first()
            .click();
        await s.until("the found note", () =>
            s.page.getByRole("heading", { level: 1, name: "Find two" }).isVisible(),
        );
    }
}
