export class WriteFlow {
    name = "write and format";

    async holds(s, relative, wanted) {
        let last = "";
        await s
            .until(`${JSON.stringify(wanted)} in ${relative}`, () => {
                last = s.read("garden", relative)?.replace(/\r\n/g, "\n");
                return last?.trimEnd() === wanted;
            })
            .catch((error) => {
                throw new Error(`${error.message}; the file holds ${JSON.stringify(last)}`);
            });
    }

    // Enter on an empty task ends the list, and Backspace takes a box away in one press.
    async lists(s) {
        const relative = "Notes/Tasks.md";
        s.write("garden", relative, "");
        await s.page.waitForTimeout(800);
        await s.openNote("garden", relative);
        const keys = s.page.keyboard;
        await s.editor().click();
        await keys.type("- [ ] one");
        await keys.press("Enter");
        await keys.press("Enter");
        await keys.type("after");
        await this.holds(s, relative, "- [ ] one\nafter");
        await keys.press("Enter");
        await keys.type("- [ ] two");
        await keys.press("Home");
        await keys.press("Backspace");
        await this.holds(s, relative, "- [ ] one\nafter\ntwo");
        await s.shot("write-lists");
    }

    async run(s) {
        await s.useRepo("garden");
        await s.menu(await s.row("Notes"), "New note");
        await s.dialog().locator("input").fill("Written");
        await s.answer("New note");
        await s.until("the new note", () =>
            s.page.getByRole("heading", { level: 1, name: "Written" }).isVisible(),
        );
        const keys = s.page.keyboard;
        await s.editor().click();
        await keys.type("## Watering");
        await keys.press("Enter");
        await keys.type("Water the ");
        await keys.press("Control+b");
        await keys.type("beds");
        await keys.press("Control+b");
        await keys.type(" and the ");
        await keys.press("Control+i");
        await keys.type("pots");
        await keys.press("Control+i");
        await keys.type(" today.");
        await keys.press("Enter");
        await keys.type("- can");
        await keys.press("Enter");
        await keys.type("hose");
        const wanted = "## Watering\nWater the **beds** and the *pots* today.\n- can\n- hose";
        await s
            .until("the formatted text in the file", () => {
                const text = s.read("garden", "Notes/Written.md");
                s.last = JSON.stringify(text);
                return text?.replace(/\r\n/g, "\n").trimEnd() === wanted;
            })
            .catch((error) => {
                throw new Error(`${error.message}; the file holds ${s.last}`);
            });
        await s.shot("write");
        const shown = await s.editor().innerText();
        s.check(shown.includes("Water the beds"), `the marks still show: ${shown.slice(0, 80)}`);
        await this.lists(s);
    }
}
