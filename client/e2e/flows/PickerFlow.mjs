// Links a note and shows a page in it with the picker, by the keys and by the menu.
export class PickerFlow {
    name = "picker";

    static NOTE = "Picker/Beds/Water plan.md";
    static TEXT = "# Water plan\n\nThe low herbs want less.\n";
    static FILES = {
        "Picker/Beds/Thyme.md": "# Thyme\n\nLikes a dry place.\n",
        "Picker/Beds/Thyme from seed.md": "# Thyme from seed\n\nSow it in March.\n",
        "Picker/Beds/Herb corner.md": "# Herb corner\n\nCut the thyme back after it flowers.\n",
        "Picker/Seasons/Dry summer.md": "# Dry summer\n\nThe thyme held, the beds did not.\n",
        "Picker/Beds/Bed chart.html":
            '<!doctype html><title>Bed chart</title><body style="background:#29382f;color:#eee;font:48px sans-serif"><h1>Quillwort corner</h1>',
    };

    async run(s) {
        for (const [name, text] of Object.entries(PickerFlow.FILES)) s.write("garden", name, text);
        s.write("garden", PickerFlow.NOTE, PickerFlow.TEXT);
        await s.page.waitForTimeout(1500);
        await s.openNote("garden", PickerFlow.NOTE);
        await this.keys(s);
        await this.chosen(s);
        await this.fromList(s);
        await this.artifact(s);
        await this.plus(s);
        await this.small(s);
        await this.titles(s);
    }

    picker(s) {
        return s.page.getByRole("dialog", { name: "Search", exact: true });
    }

    field(s) {
        return this.picker(s).locator("input");
    }

    saved(s) {
        return s.read("garden", PickerFlow.NOTE);
    }

    async end(s) {
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
    }

    async hits(s, first) {
        await s.until(`${first} as the first row`, async () => {
            const row = await this.picker(s).getByRole("option").first().innerText();
            return row.split("\n")[0].trim() === first;
        });
    }

    async keys(s) {
        await this.end(s);
        await s.page.keyboard.type("See ");
        await s.page.keyboard.press("Control+Shift+L");
        await this.picker(s).waitFor();
        await s.page.keyboard.type("beds thyme");
        await this.hits(s, "Thyme");
        await s.page.waitForTimeout(600);
        await s.shot("picker-panel");
        await s.page.keyboard.press("Escape");
        await this.picker(s).waitFor({ state: "detached" });
        await s.page.keyboard.type("also ");
        await s.until("typing goes on in the note after Escape", () =>
            this.saved(s).includes("See also "),
        );
        await s.page.keyboard.press("Control+Shift+L");
        await this.picker(s).waitFor();
        await s.page.keyboard.type("beds thyme from");
        await s.page.keyboard.press("Enter");
        await s.until("the link to the first hit of the last words", () =>
            /See also \[\[[^\]]*Thyme from seed\]\]/.test(this.saved(s)),
        );
    }

    async chosen(s) {
        await this.end(s);
        await s.page.keyboard.press("Control+Home");
        const line = s.editor().locator(".cm-line", { hasText: "The low herbs" });
        await line.click({ position: { x: 2, y: 12 } });
        await s.page.keyboard.press("Home");
        for (let words = 0; words < 2; words++) await s.page.keyboard.press("Control+ArrowRight");
        await s.page.keyboard.press("Control+Shift+ArrowRight");
        await s.page.keyboard.press("Control+Shift+L");
        await this.picker(s).waitFor();
        const word = (await this.field(s).inputValue()).trim();
        await s.shot("picker-chosen");
        await s.page.keyboard.type("dry summer");
        await this.hits(s, "Dry summer");
        await s.page.keyboard.press("Enter");
        await s.until(`the link with the word "${word}"`, () =>
            /\[\[[^\]|]*Dry summer\|[^\]]+\]\]/.test(this.saved(s)),
        );
        s.note(this.saved(s).split("\n")[2]);
    }

    async fromList(s) {
        await this.end(s);
        await s.page.keyboard.press("Enter");
        await s.page.keyboard.type("Also [[beds thyme");
        const list = s.page.getByRole("listbox", { name: "Link to a note" });
        await list.waitFor();
        await s.page.waitForTimeout(700);
        await s.shot("picker-list");
        // The same as a click on the row "Search everything".
        await s.page.keyboard.press("Tab");
        await this.picker(s).waitFor();
        s.check((await this.field(s).inputValue()) === "beds thyme", "the typed words are lost");
        await this.hits(s, "Thyme");
        await s.page.keyboard.press("Enter");
        await s.until("one link in the place of the typed words", () =>
            /Also \[\[[^\]]*Thyme\]\]/.test(this.saved(s)),
        );
    }

    async artifact(s) {
        await this.end(s);
        // The start of the line is plain text. A link has a menu of its own.
        const line = s.editor().locator(".cm-line", { hasText: /^Also/ });
        await line.click({ button: "right", position: { x: 12, y: 12 } });
        await s.page.waitForTimeout(300);
        await s.shot("picker-menu");
        await s.page.getByRole("menuitem", { name: /Insert an artifact/ }).click();
        await this.picker(s).waitFor();
        // Words of the page itself, not of its name.
        await s.page.keyboard.type("quillwort corner");
        await this.hits(s, "Bed chart");
        await s.page.waitForTimeout(1500);
        await s.shot("picker-artifacts");
        await s.page.keyboard.press("Enter");
        await s.until("the page under the line", () =>
            /!\[\[[^\]]*Bed chart[^\]]*\]\]/.test(this.saved(s)),
        );
        await s.page.waitForTimeout(1500);
        await s.shot("picker-in-note");
    }

    // The button beside the info button, and its key.
    async plus(s) {
        await s.page.getByRole("button", { name: "Add to this note" }).click();
        const entry = s.page.getByRole("menuitem", { name: /^Artifact/ });
        await entry.waitFor();
        await s.page.waitForTimeout(400);
        await s.shot("picker-plus");
        await entry.click();
        await this.picker(s).waitFor();
        await this.hits(s, "Bed chart");
        await s.page.keyboard.press("Escape");
        await this.picker(s).waitFor({ state: "detached" });
        await s.page.keyboard.press("Control+Shift+A");
        await this.picker(s).waitFor();
        await this.hits(s, "Bed chart");
        await s.page.keyboard.press("Escape");
        await this.picker(s).waitFor({ state: "detached" });
    }

    async small(s) {
        await s.size([560, 480]);
        // A click could meet the page in the note.
        await s.editor().focus();
        await s.page.keyboard.press("Control+Shift+L");
        await this.picker(s).waitFor();
        await s.page.keyboard.type("thyme");
        await this.hits(s, "Thyme");
        await s.page.waitForTimeout(500);
        await s.shot("picker-small");
        await s.page.keyboard.press("Escape");
        await s.size(null);
    }

    async titles(s) {
        await s.page.keyboard.press("Control+Shift+F");
        const field = s.page.getByPlaceholder("Search notes and artifacts");
        await field.waitFor();
        await field.fill("beds thyme");
        const results = s.page.getByRole("listbox", { name: "Results" });
        await s.until("the hit in a text", async () =>
            (await results.innerText()).includes("Herb corner"),
        );
        await s.page.waitForTimeout(500);
        await s.shot("search-words");
        // The folder does not count any more, so the words must be in the title.
        await field.fill("thyme");
        await s.page.getByText("Titles only").first().click();
        await s.until("no hit in a text", async () => {
            const text = await results.innerText();
            return text.includes("Thyme") && !text.includes("Herb corner");
        });
        await s.shot("search-titles");
    }
}
