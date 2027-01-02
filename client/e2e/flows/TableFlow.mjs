import fs from "node:fs";

const HEAD = ["Plant", "Bed", "Count"];
const BEAN = ["Bean", "North", "6"];
const LEEK = ["Leek", "South", "4"];
const KALE = ["Kale", "East", "2"];

export class TableFlow {
    name = "edit a table in place";

    static NOTE = "Notes/Beds table.md";

    // A table as Folium writes its cells.
    static table(...rows) {
        const line = (cells) => `|${cells.map((cell) => (cell ? ` ${cell} ` : "  ")).join("|")}|`;
        const [head, ...body] = rows;
        return [line(head), line(head.map(() => "---")), ...body.map(line)].join("\n");
    }

    static text(...rows) {
        return `Beds for the summer.\n\n${TableFlow.table(...rows)}\n\nEnd.`;
    }

    note(s) {
        return s.page.locator(".screen:not([hidden]) div.note");
    }

    cell(s, row, column) {
        return this.note(s).locator(`.cm-table [data-row="${row}"][data-column="${column}"]`);
    }

    field(s) {
        return this.note(s).locator(".cm-cell-edit textarea");
    }

    button(s, name) {
        return this.note(s).getByRole("button", { name, exact: true });
    }

    async holds(s, wanted, file = TableFlow.NOTE) {
        let last = "";
        await s
            .until(`${JSON.stringify(wanted)} in the note`, () => {
                last = s.read("garden", file)?.replace(/\r\n/g, "\n");
                return last?.trimEnd() === wanted;
            })
            .catch((error) => {
                throw new Error(`${error.message}; the file holds ${JSON.stringify(last)}`);
            });
    }

    // Opens a cell with the caret at the end of its text.
    async open(s, row, column) {
        await this.cell(s, row, column).click();
        await this.field(s).waitFor();
        await s.page.keyboard.press("End");
    }

    async value(s, wanted) {
        await s.until(`the open cell with "${wanted}"`, async () => {
            const field = this.field(s);
            return (await field.count()) === 1 && (await field.inputValue()) === wanted;
        });
        const focused = await this.field(s).evaluate((input) => input === document.activeElement);
        s.check(focused, `the cell "${wanted}" has not the focus`);
    }

    async choose(s, menu, entry) {
        await this.button(s, menu).click();
        await s.page.getByRole("menuitem", { name: entry, exact: true }).click();
    }

    async run(s) {
        const start = TableFlow.text(HEAD, BEAN, LEEK, KALE);
        s.write("garden", TableFlow.NOTE, `${start}\n`);
        s.write("garden", "Notes/Other bed.md", "Water the mint.\n");
        await s.page.waitForTimeout(800);
        await this.leave(s, start);
        await this.typing(s);
        await this.menus(s);
        await this.asText(s);
        await this.outside(s);
        await this.copyAndSearch(s);
        await this.widths(s);
        await this.wide(s);
        await this.fitted(s);
        await this.phone(s);
    }

    async leave(s, start) {
        await s.openNote("garden", TableFlow.NOTE);
        await this.cell(s, 0, 0).waitFor();
        await s.openNote("garden", "Notes/Other bed.md");
        await s.page.waitForTimeout(1500);
        s.check(s.read("garden", TableFlow.NOTE) === `${start}\n`, "opening changed the file");
        await s.openNote("garden", TableFlow.NOTE);
    }

    async typing(s) {
        const keys = s.page.keyboard;
        await this.open(s, 1, 1);
        await keys.type(" wall");
        const walled = ["Bean", "North wall", "6"];
        await this.holds(s, TableFlow.text(HEAD, walled, LEEK, KALE));
        // Saving does not move the caret out of the cell.
        await s.page.waitForTimeout(1500);
        await keys.type("s");
        const walls = ["Bean", "North walls", "6"];
        await this.holds(s, TableFlow.text(HEAD, walls, LEEK, KALE));
        await this.value(s, "North walls");
        await s.shot("table-cell-open");

        await keys.press("Tab");
        await this.value(s, "6");
        await keys.type("0");
        const sixty = ["Bean", "North walls", "60"];
        await this.holds(s, TableFlow.text(HEAD, sixty, LEEK, KALE));
        await keys.press("Enter");
        await this.value(s, "4");
        await keys.press("Escape");
        await s.until("no open cell", async () => (await this.field(s).count()) === 0);
        await this.holds(s, TableFlow.text(HEAD, sixty, LEEK, KALE));

        await this.open(s, 3, 0);
        await keys.type("s");
        const kales = ["Kales", "East", "2"];
        await this.holds(s, TableFlow.text(HEAD, sixty, LEEK, kales));
        await keys.press("Control+z");
        await this.holds(s, TableFlow.text(HEAD, sixty, LEEK, KALE));
        await this.value(s, "Kale");
        await keys.press("Control+y");
        await this.holds(s, TableFlow.text(HEAD, sixty, LEEK, kales));
        await keys.press("Control+z");
        await keys.press("Escape");
    }

    async menus(s) {
        const keys = s.page.keyboard;
        const bean = ["Bean", "North walls", "60"];
        const before = TableFlow.text(HEAD, bean, LEEK, KALE);
        await this.holds(s, before);

        await this.open(s, 1, 1);
        await this.button(s, "Column menu").click();
        await s.page.getByRole("menuitem", { name: "Insert column right" }).waitFor();
        await s.shot("table-column-menu");
        await s.page.getByRole("menuitem", { name: "Insert column right" }).click();
        await this.value(s, "");
        await keys.type("Sun");
        await this.holds(
            s,
            TableFlow.text(
                ["Plant", "Bed", "", "Count"],
                ["Bean", "North walls", "Sun", "60"],
                ["Leek", "South", "", "4"],
                ["Kale", "East", "", "2"],
            ),
        );
        // The letters and the new column are a step each, or more for slow typing.
        for (let step = 0; step < 4; step++) {
            if (s.read("garden", TableFlow.NOTE).trimEnd() === before) break;
            await keys.press("Control+z");
            await s.page.waitForTimeout(1200);
        }
        await this.holds(s, before);

        await this.open(s, 2, 0);
        await this.choose(s, "Column menu", "Sort by this column");
        await this.holds(s, TableFlow.text(HEAD, bean, KALE, LEEK));
        await this.value(s, "Leek");
        await this.choose(s, "Column menu", "Sort by this column");
        await this.holds(s, TableFlow.text(HEAD, LEEK, KALE, bean));
        await this.value(s, "Leek");
        await keys.press("Control+z");
        await keys.press("Control+z");
        await this.holds(s, before);

        await keys.press("Escape");
        await this.field(s).waitFor({ state: "detached" });
        await this.cell(s, 0, 1).hover();
        const arrow = this.button(s, "Sort by this column");
        await arrow.hover();
        await s.shot("table-sort-arrow");
        const at = await arrow.boundingBox();
        const words = await this.cell(s, 0, 1).locator(".cm-cell-text").boundingBox();
        const gap = at.x - (words.x + words.width);
        s.check(gap >= 0 && gap < 12, `the arrow is ${gap} px from its heading`);
        await arrow.click();
        await this.holds(s, TableFlow.text(HEAD, KALE, bean, LEEK));
        s.check((await this.field(s).count()) === 0, "the arrow opened a cell");
        await s.shot("table-sorted");
        await keys.press("Control+z");
        await this.holds(s, before);

        await this.open(s, 1, 2);
        await this.choose(s, "Column menu", "Delete column");
        const two = (row) => row.slice(0, 2);
        await this.holds(s, TableFlow.text(...[HEAD, bean, LEEK, KALE].map(two)));
        await this.value(s, "North walls");
        await keys.press("Control+z");
        await this.holds(s, before);

        await this.open(s, 1, 0);
        await this.button(s, "Row menu").click();
        await s.page.getByRole("menuitem", { name: "Insert row below" }).waitFor();
        await s.shot("table-row-menu");
        await s.page.getByRole("menuitem", { name: "Insert row below" }).click();
        await this.value(s, "");
        await keys.type("Mint");
        await this.holds(s, TableFlow.text(HEAD, bean, ["Mint", "", ""], LEEK, KALE));
        await this.choose(s, "Row menu", "Delete row");
        await this.holds(s, before);
        await this.value(s, "Leek");

        await this.button(s, "Add a column").click();
        const wider = [HEAD, bean, LEEK, KALE].map((row) => [...row, ""]);
        await this.holds(s, TableFlow.text(...wider));
        await this.value(s, "");
        await keys.press("Control+z");
        await this.holds(s, before);
        await this.open(s, 1, 0);
        await this.button(s, "Add a row").click();
        await this.holds(s, TableFlow.text(HEAD, bean, LEEK, KALE, ["", "", ""]));
        await this.value(s, "");
        await keys.press("Control+z");
        await this.holds(s, before);
        await keys.press("Escape");
    }

    async asText(s) {
        const before = s.read("garden", TableFlow.NOTE);
        await this.open(s, 1, 0);
        await this.choose(s, "Column menu", "Edit table as text");
        const block = this.note(s).locator(".cm-table-block");
        await s.until("the table as text", async () => (await block.count()) === 0);
        await this.note(s).getByText("| Plant | Bed | Count |").waitFor();
        await this.note(s).getByText("End.").click();
        await s.until("the table again", async () => (await block.count()) === 1);
        await s.page.waitForTimeout(1200);
        s.check(s.read("garden", TableFlow.NOTE) === before, "showing the text changed the file");
    }

    async outside(s) {
        const keys = s.page.keyboard;
        const bean = ["Bean", "North walls", "60"];
        await this.open(s, 2, 1);
        await keys.type("a");
        const leek = ["Leek", "Southa", "4"];
        await this.holds(s, TableFlow.text(HEAD, bean, leek, KALE));
        const mint = ["Mint", "West", "1"];
        s.write("garden", TableFlow.NOTE, `${TableFlow.text(HEAD, mint, bean, leek, KALE)}\n`);
        const rows = this.note(s).locator(".cm-table tr");
        await s.until("the row from the disk", async () => (await rows.count()) === 5);
        await this.value(s, "Southa");
        await keys.type("b");
        await this.holds(s, TableFlow.text(HEAD, mint, bean, ["Leek", "Southab", "4"], KALE));
        await keys.press("Escape");
    }

    async copyAndSearch(s) {
        const note = this.note(s);
        await s.page.evaluate(() => {
            window.copied = null;
            document.addEventListener("copy", (event) => {
                window.copied = event.clipboardData.getData("text/plain");
            });
        });
        const first = await note.getByText("Beds for the summer.").boundingBox();
        const last = await note.getByText("End.").boundingBox();
        await s.page.mouse.move(first.x + 1, first.y + first.height / 2);
        await s.page.mouse.down();
        await s.page.mouse.move(last.x + last.width - 1, last.y + last.height / 2, { steps: 12 });
        await s.page.mouse.up();
        await s.page.keyboard.press("Control+c");
        const copied = (await s.page.evaluate(() => window.copied))?.replace(/\r\n/g, "\n");
        s.check(
            copied?.includes("| Mint | West | 1 |\n| Bean |"),
            `the copy is not Markdown: ${JSON.stringify(copied)}`,
        );

        await note.getByText("Beds for the summer.").click();
        await s.page.keyboard.press("Control+f");
        const wanted = s.page.locator(".cm-search:visible input[name=search]");
        // The panel takes the words with each key.
        await wanted.pressSequentially("East");
        await s.page.keyboard.press("Enter");
        const found = note.locator(".cm-cell-found");
        await s.until("the marked cell", async () => (await found.count()) === 1);
        s.check((await found.innerText()).trim() === "East", "another cell is marked");
        await s.page.keyboard.press("Escape");
    }

    async widths(s) {
        const file = "Notes/Widths.md";
        const table = "| a | b |\n| --- | --- |\n| one | two |";
        const text = `Sizes.\n\n<!--octarine-table-cols:[1,2]-->\n${table}\n\nEnd.`;
        s.write("garden", file, `${text}\n`);
        await s.page.waitForTimeout(800);
        await s.openNote("garden", file);
        await this.cell(s, 1, 0).waitFor();
        s.check(!(await this.note(s).innerText()).includes("octarine"), "the widths line shows");
        await this.open(s, 1, 0);
        await s.page.keyboard.type("s");
        await this.holds(s, text.replace("one", "ones"), file);
        await s.page.keyboard.press("Escape");
    }

    // The tops of the lines of text and of the rows of the table.
    tops(s) {
        return s
            .editor()
            .evaluate((text) =>
                [...text.querySelectorAll(".cm-line, .cm-table tr")].map(
                    (line) => line.getBoundingClientRect().top,
                ),
            );
    }

    // How far the widest scrolling part around the note reaches over its own width.
    sideways(s) {
        return s.editor().evaluate((text) => {
            let worst = 0;
            for (let one = text.parentElement; one; one = one.parentElement) {
                if (/auto|scroll/.test(getComputedStyle(one).overflowX)) {
                    worst = Math.max(worst, one.scrollWidth - one.clientWidth);
                }
            }
            return worst;
        });
    }

    async still(s, before, what) {
        const after = await this.tops(s);
        const moved = after.map((top, at) => Math.abs(top - before[at]));
        s.check(Math.max(...moved) <= 1, `${what} moves a row by ${Math.max(...moved)} px`);
    }

    async wide(s) {
        const names = ["Variety", "Bed", "Plants", "Staked", "Fed with", "Picked", "Sown"];
        const head = [...names, "Watered", "Soil", "Notes"];
        const row = [
            "Red cherry",
            "North bed",
            "6",
            "Yes",
            "Nettle feed, bone meal",
            "31",
            "April",
            "Every evening",
            "Loam with leaf mould",
            "Keeps well on the vine",
        ];
        s.write(
            "garden",
            "Notes/Wide bed.md",
            `Above.\n\n${TableFlow.table(head, row, row)}\n\nBelow.\n`,
        );
        await s.page.waitForTimeout(800);
        await s.openNote("garden", "Notes/Wide bed.md");
        await this.cell(s, 1, 0).waitFor();
        const box = this.note(s).locator(".cm-table-scroll");
        const over = await box.evaluate((one) => one.scrollWidth - one.clientWidth);
        s.check(over > 0, "the box of a wide table does not scroll");
        const before = await this.tops(s);
        await this.cell(s, 1, 1).hover();
        await this.button(s, "Column menu").waitFor();
        await this.still(s, before, "showing the handles");
        await this.open(s, 1, 1);
        await this.still(s, before, "an open cell");
        s.check((await this.sideways(s)) <= 1, "the page scrolls sideways");

        const handle = this.button(s, "Column menu");
        const centered = async () => {
            const at = await handle.boundingBox();
            const cell = await this.cell(s, 1, 1).boundingBox();
            return Math.abs(at.x + at.width / 2 - cell.x - cell.width / 2) <= 2;
        };
        await s.until("the handle over its column", centered);
        await s.shot("table-wide");
        await box.evaluate((one) => (one.scrollLeft = 40));
        await s.until("the handle follows its column", centered);
        await box.evaluate((one) => (one.scrollLeft = one.scrollWidth));
        await s.until(
            "no handle for a column out of sight",
            async () => !(await handle.isVisible()),
        );
        await box.evaluate((one) => (one.scrollLeft = 0));
        await s.page.keyboard.press("Escape");
    }

    // Where the note, the table and its columns are.
    shape(s) {
        return this.note(s)
            .locator(".cm-table-block")
            .evaluate((block) => {
                const box = block.querySelector(".cm-table-scroll");
                const cells = [...block.querySelectorAll('[data-row="1"]')];
                const words = cells.map((cell) => {
                    const range = document.createRange();
                    range.selectNodeContents(cell.querySelector(".cm-cell-text"));
                    return range.getBoundingClientRect().width;
                });
                return {
                    note: block.getBoundingClientRect().width,
                    table: box.getBoundingClientRect().width,
                    over: box.scrollWidth - box.clientWidth,
                    columns: cells.map((cell) => cell.getBoundingClientRect().width),
                    words,
                };
            });
    }

    // Short columns stay short, and long text takes the width that is free.
    async fitted(s) {
        const long =
            "Water it each evening in a dry week, and keep the leaves dry. Feed it with nettle " +
            "water when the first flowers open, and tie the stems to a stake before they bend.";
        const address = `https://example.org/${"a".repeat(280)}`;
        const notes = {
            "Long care": [
                ["Plant", "What it needs"],
                ["**Tomato**", long],
                ["**Artichoke**", "A warm wall and **much** room."],
            ],
            "Short care": [
                ["Plant", "Bed"],
                ["Bean", "North"],
                ["Leek", "South"],
            ],
            "Picture care": [
                ["Plant", "What it needs"],
                ['<img src="../.pictures/leaf.svg" alt="A leaf of a very old plant">', long],
                ['<img src="../.pictures/none.svg" alt="Gone picture">', long],
            ],
            "Long address": [
                ["Plant", "Source"],
                ["Bean", address],
            ],
        };
        s.write(
            "garden",
            ".pictures/leaf.svg",
            '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80">' +
                '<rect width="240" height="80" fill="#557755"/></svg>',
        );
        for (const [name, rows] of Object.entries(notes)) {
            s.write("garden", `Notes/${name}.md`, `${TableFlow.text(...rows)}\n`);
        }
        await s.page.waitForTimeout(800);
        for (const name of Object.keys(notes)) {
            await s.size(null);
            await s.openNote("garden", `Notes/${name}.md`);
            const before = s.read("garden", `Notes/${name}.md`);
            for (const width of [400, 600, 1000, 1400]) {
                await this.fits(s, name, width);
            }
            s.check(s.read("garden", `Notes/${name}.md`) === before, `${name} was changed`);
        }
        await s.size(null);
        // The flows after this one find the list of files as it was.
        await s.openNote("garden", TableFlow.NOTE);
        for (const name of Object.keys(notes)) fs.rmSync(s.file("garden", `Notes/${name}.md`));
        fs.rmSync(s.file("garden", ".pictures"), { recursive: true, force: true });
        await s.page.waitForTimeout(800);
    }

    async pictured(s, what, width) {
        const leaf = this.cell(s, 1, 0).locator(".cm-cell-text .cm-html-image");
        await s.until(`${what}: the picture at its own width`, async () => {
            return Math.abs((await leaf.boundingBox()).width - 240) <= 1;
        });
        const lost = this.cell(s, 2, 0).locator(".cm-cell-text .cm-html-image");
        const words = await lost.boundingBox();
        s.check(words.width > 40, `${what}: the words of a lost picture have ${words.width} px`);
        await s.shot(`table-picture-care-${width}`);
    }

    async fits(s, name, width) {
        const what = `${name} at ${width}`;
        // The window that gives the note this width, as near as its own limit lets it.
        await s.size([width, 900]);
        await this.cell(s, 1, 0).waitFor();
        await s.page.waitForTimeout(200);
        const closed = await this.shape(s);
        const shown = JSON.stringify(closed);
        s.check(closed.table <= closed.note + 1, `${what} is wider than the note: ${shown}`);
        s.check((await this.sideways(s)) <= 1, `${what} makes the page scroll sideways`);
        if (name === "Picture care") return this.pictured(s, what, width);
        if (width === 400) {
            const scroll = this.note(s).locator(".cm-table-scroll");
            const hidden = await scroll.evaluate((one) => one.scrollWidth - one.clientWidth);
            s.check(hidden <= 1, `${what}: ${hidden} px of the table are out of sight`);
        }
        if (name === "Short care") {
            s.check(closed.table < closed.note - 20, `${what} fills the note: ${shown}`);
        } else {
            s.check(closed.columns[0] < 160, `${what} has a wide first column: ${shown}`);
            const room = closed.note - closed.columns[0] > 420;
            if (room) s.check(closed.words[1] > 320, `${what} leaves width unused: ${shown}`);
        }
        for (const [row, column] of name === "Long care"
            ? [
                  [1, 0],
                  [2, 0],
                  [2, 1],
              ]
            : [[1, 0]]) {
            await this.open(s, row, column);
            await s.page.waitForTimeout(100);
            const opened = await this.shape(s);
            const moved = opened.columns.map((one, at) => Math.abs(one - closed.columns[at]));
            s.check(Math.max(...moved) <= 1, `${what}: an open cell moves a column by ${moved}`);
            if (width >= 1000 || name === "Short care") {
                const edge = await this.note(s).locator(".cm-table-scroll").boundingBox();
                const strip = await this.button(s, "Add a column").boundingBox();
                const gap = strip.x - edge.x - edge.width;
                s.check(gap >= -1 && gap < 12, `${what}: the strip is ${gap} px from the table`);
                const below = await this.button(s, "Add a row").boundingBox();
                s.check(Math.abs(below.width - edge.width) <= 1, `${what}: the row strip is off`);
            }
            await s.page.keyboard.press("Escape");
            await this.field(s).waitFor({ state: "detached" });
            await s.page.waitForTimeout(100);
            const again = await this.shape(s);
            const back = again.columns.map((one, at) => Math.abs(one - closed.columns[at]));
            s.check(Math.max(...back) <= 1, `${what}: a closed cell moves a column by ${back}`);
        }
        // An open cell can have scrolled the table.
        const box = this.note(s).locator(".cm-table-scroll");
        await box.evaluate((one) => (one.scrollLeft = 0));
        await s.shot(`table-${name.toLowerCase().replace(" ", "-")}-${width}`);
    }

    async phone(s) {
        await s.openNote("garden", TableFlow.NOTE);
        await s.size([390, 844]);
        await s.reload();
        await this.cell(s, 1, 0).waitFor();
        const before = await this.tops(s);
        await this.open(s, 2, 0);
        await this.still(s, before, "an open cell on a narrow window");
        for (const name of ["Column menu", "Row menu", "Add a column", "Add a row"]) {
            const at = await this.button(s, name).boundingBox();
            s.check(at.x >= 0 && at.x + at.width <= 390, `${name} is cut: ${JSON.stringify(at)}`);
            // What takes the touch can be larger than what is drawn.
            const [width, height] = await this.button(s, name).evaluate((button) => {
                const area = getComputedStyle(button, "::before");
                return [parseFloat(area.width), parseFloat(area.height)];
            });
            s.check(width >= 44 && height >= 44, `${name} takes ${width} by ${height}`);
        }
        s.check((await this.sideways(s)) <= 1, "the narrow page scrolls sideways");
        await s.shot("table-phone");
        await this.button(s, "Column menu").click();
        const sheet = s.page.locator('[role="dialog"][aria-modal="true"]');
        await sheet.getByRole("menuitem", { name: "Insert column left" }).waitFor();
        await s.page.waitForTimeout(400);
        await s.shot("table-phone-sheet");
        await s.page.keyboard.press("Escape");
        await this.phoneBar(s);
        await s.size(null);
    }

    // The bar above the keyboard writes nothing beside a table while a cell is open.
    async phoneBar(s) {
        const file = "Notes/Widths.md";
        // The list of notes is not on a phone screen, so the note opens at full width.
        await s.size(null);
        await s.openNote("garden", file);
        await s.size([390, 844]);
        await this.cell(s, 1, 1).waitFor();
        const before = s.read("garden", file);
        await this.open(s, 1, 1);
        const bar = s.page.getByRole("toolbar", { name: "Edit" });
        const tool = (name) => bar.getByRole("button", { name, exact: true });
        for (const name of ["Link", "List", "Check box", "Attach file"]) {
            const off = await tool(name).getAttribute("aria-disabled");
            s.check(off === "true", `${name} is on while a cell is open`);
        }
        await tool("Bold").click();
        await s.page.keyboard.type("x");
        // Every byte but the typed cell stays, the line of widths with them.
        const wanted = before.replace("| two |", "| two**x** |");
        await s.until("the bold letter in the cell", () => s.read("garden", file) === wanted);
        await s.page.keyboard.press("Escape");
    }
}
