import { Finger } from "./Finger.mjs";

// Formats chosen words with the bar above the keyboard, by touch.
export class FormatFlow {
    name = "format bar";

    static NOTE = "Mint bed.md";
    static TEXT = "# Mint bed\n\nWater the mint daily.\n\nCut the sage in spring.\n";
    static TOOLS = ["Text style", "Bold", "Italic", "Strikethrough", "Code", "Link"];

    // The width of the page in units, as on a common phone. The bar does not fit there.
    static UNITS = 366;
    static BAR = ".format-tools";

    async run(w) {
        w.phone.home();
        await w.endProcess();
        // The density that gives this width on the screen of this emulator.
        const [, width] = w.phone.shell("wm", "size").match(/Physical size: (\d+)x/);
        const density = Math.round((Number(width) * 160) / FormatFlow.UNITS);
        w.phone.shell("wm", "density", String(density));
        // Larger text of the system pushes more of the bar out of sight than the steps expect.
        const scale = w.phone.shell("settings", "get", "system", "font_scale").trim();
        w.phone.shell("settings", "put", "system", "font_scale", "1.0");
        try {
            w.phone.open();
            await this.steps(w);
        } finally {
            w.phone.leavePage();
            w.phone.shell("wm", "density", "reset");
            if (scale !== "null") w.phone.shell("settings", "put", "system", "font_scale", scale);
        }
    }

    async steps(w) {
        w.server.write(FormatFlow.NOTE, FormatFlow.TEXT);
        const page = await w.phone.page();
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await w.file("Mint bed");
        const finger = new Finger(w, page);
        await page.until("the note", () => finger.words("sage"));

        await this.choose(w, page, finger);
        await this.format(w, page, finger);
        await this.search(w, page, finger);
        await this.strike(w, page, finger);
        w.sound();
    }

    async saved(w, page, wanted) {
        let last = "";
        await page
            .until("the saved text", async () => {
                const args = { repo_id: w.repo.id, path: FormatFlow.NOTE };
                last = (await page.invoke("open_document", args)).text;
                return last === wanted;
            })
            .catch((e) => {
                throw new Error(
                    `${e.message}: ${JSON.stringify(wanted)}, not ${JSON.stringify(last)}`,
                );
            });
    }

    async kept(w, finger, words, after) {
        const now = await finger.selected();
        w.check(now === words, `after ${after} the chosen text is ${JSON.stringify(now)}`);
        w.check(finger.keyboard(), `after ${after} the keyboard is closed`);
    }

    async choose(w, page, finger) {
        const box = await finger.words("daily");
        await finger.tapAt(box.right - 2, (box.top + box.bottom) / 2);
        await w.until("the keyboard", () => finger.keyboard());
        await page.until("the usual tools", () => finger.control("Attach file"));
        w.picture("format-usual");
        await finger.hold("mint");
        await page.until("a chosen word", async () => (await finger.selected()) === "mint");
        for (const tool of FormatFlow.TOOLS) {
            await page.until(`the tool ${tool}`, () => finger.control(tool));
        }
        await this.kept(w, finger, "mint", "a long press");
        w.picture("format-chosen");
        w.say("a long press chooses the word, and the bar shows the tools for it");
    }

    async format(w, page, finger) {
        const line = "Water the mint daily.";
        const say = async (to, after) => {
            await this.saved(w, page, FormatFlow.TEXT.replace(line, to));
            await this.kept(w, finger, "mint", after);
        };
        await finger.tap("Bold");
        await say("Water the **mint** daily.", "Bold");
        await finger.tap("Italic");
        await say("Water the ***mint*** daily.", "Italic");
        await finger.tap("Text style");
        await page.until("the styles", () => finger.control("Heading 2"));
        // Android shows its own bar again some moments after a change.
        await w.sleep(1000);
        w.picture("format-styles");
        await finger.tap("Heading 2");
        await say("## Water the ***mint*** daily.", "Heading 2");
        w.picture("format-heading");
        w.say("bold, italic and Heading 2 are saved, and the word and the keyboard stay");
    }

    async search(w, page, finger) {
        const row = () =>
            page.evaluate(() => {
                const all = [...document.querySelectorAll(".format-tools .row")];
                const { scrollLeft, scrollWidth, clientWidth } = all.find((one) =>
                    one.checkVisibility(),
                );
                return { scrollLeft, hidden: scrollWidth - clientWidth };
            });
        const { hidden } = await row();
        w.check(hidden > 1, "the whole bar shows, so a swipe proves nothing");
        const box = await finger.control("Strikethrough", FormatFlow.BAR);
        const y = (box.top + box.bottom) / 2;
        await finger.drag([box.left + 20, y], [40, y], 300);
        await page.until("a bar that moved", async () => (await row()).scrollLeft > 0);
        w.check((await finger.selected()) === "mint", "the swipe changed the selection");
        w.picture("format-swiped");
        w.say(`the bar moves with a swipe; ${Math.round(hidden)} units were out of sight`);
        await finger.tap("More", FormatFlow.BAR);
        await finger.tap("Search for this");
        await page.until("the search with the word", () =>
            page.evaluate(() =>
                [...document.querySelectorAll("input")].some(
                    (one) => one.checkVisibility() && one.value === "mint",
                ),
            ),
        );
        await w.sleep(800);
        w.picture("format-search");
        w.say("Search for this opens the search with the word");
        for (let presses = 0; !(await finger.words("sage")); presses++) {
            w.check(presses < 3 && w.phone.shown(), "Back does not lead to the note");
            w.phone.back();
            await w.sleep(1000);
        }
        w.picture("format-after-search");
    }

    async strike(w, page, finger) {
        const before = FormatFlow.TEXT.replace("Water the mint", "## Water the ***mint***");
        await finger.hold("sage");
        await page.until("a chosen word", async () => (await finger.selected()) === "sage");
        await w.sleep(500);
        const word = await finger.words("sage");
        const first = await finger.words("Water");
        // The handle hangs under the start of the word.
        const grip = [word.left - 6, word.bottom + 10];
        await finger.drag(grip, [first.left + 1, (first.top + first.bottom) / 2 + 14], 1500);
        await page.until("two chosen paragraphs", async () => {
            const chosen = await finger.selected();
            return chosen.startsWith("Water") && chosen.endsWith("sage");
        });
        w.picture("format-two-paragraphs");
        await finger.tap("Strikethrough");
        const struck = before
            .replace("Water the ***mint*** daily.", "~~Water the ***mint*** daily.~~")
            .replace("Cut the sage", "~~Cut the sage~~");
        await this.saved(w, page, struck);
        const shown = await page.evaluate(
            () =>
                [...document.querySelectorAll(".cm-content")].find((one) => one.checkVisibility())
                    .innerText,
        );
        w.check(!shown.includes("~~"), "the marks show");
        w.picture("format-struck");
        w.say("a handle takes two paragraphs, and both are struck through with no marks");

        const free = await finger.words("spring");
        await finger.tapAt(free.right - 2, (free.top + free.bottom) / 2);
        await page.until("no chosen text", async () => (await finger.selected()) === "");
        await finger.tap("Undo");
        await this.saved(w, page, before);
        w.say("one press on Undo takes back one step");
    }
}
