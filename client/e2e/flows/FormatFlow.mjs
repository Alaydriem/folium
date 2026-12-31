import { spawnSync } from "node:child_process";
import { NoteFiles } from "../lib/NoteFiles.mjs";

export class FormatFlow {
    name = "format selected text";

    static LINE = "Rake the north bed and water the mint.";
    static TABLE = "Beds\n\n| Plant | Bed |\n| --- | --- |\n| Bean pole | North |\n\nEnd\n";
    static CASES = [
        ["Bold", "**mint**"],
        ["Italic", "*mint*"],
        ["Strikethrough", "~~mint~~"],
        ["Code", "`mint`"],
    ];

    bar(s) {
        return s.page.getByRole("toolbar", { name: "Format" }).locator("visible=true");
    }

    tool(s, name) {
        return this.bar(s).getByRole("button", { name, exact: true });
    }

    // Where some words are on the screen.
    async place(s, words) {
        return s.editor().evaluate((text, wanted) => {
            const walk = document.createTreeWalker(text, NodeFilter.SHOW_TEXT);
            while (walk.nextNode()) {
                const from = walk.currentNode.data.indexOf(wanted);
                if (from < 0) continue;
                const range = document.createRange();
                range.setStart(walk.currentNode, from);
                range.setEnd(walk.currentNode, from + wanted.length);
                const { left, right, top, bottom } = range.getBoundingClientRect();
                return { left, right, top, bottom };
            }
            return null;
        }, words);
    }

    // Drags the mouse over the words, from the first to the last.
    async drag(s, first, last = first) {
        // A press on selected words would move them.
        await s.editor().focus();
        await s.page.keyboard.press("ArrowRight");
        const from = await this.place(s, first);
        const to = await this.place(s, last);
        s.check(from && to, `not on the screen: ${first}, ${last}`);
        const { mouse } = s.page;
        await mouse.move(from.left + 0.5, (from.top + from.bottom) / 2);
        await mouse.down();
        await mouse.move(to.right - 0.5, (to.top + to.bottom) / 2, { steps: 8 });
        s.check((await this.bar(s).count()) === 0, "the bar shows while the mouse is down");
        await mouse.up();
        await this.bar(s).waitFor();
    }

    // The bar never lies over the words.
    async clear(s, words) {
        const at = await this.place(s, words);
        const bar = await this.bar(s).boundingBox();
        const free = bar.y + bar.height <= at.top || bar.y >= at.bottom;
        s.check(free, `the bar lies over ${words}`);
    }

    // Each row of an open menu is in the window and inside its box.
    async whole(s, name, rows) {
        const menu = s.page.getByRole("menu", { name }).locator("visible=true");
        const box = await menu.boundingBox();
        const found = await menu.locator("[role^=menuitem]").all();
        s.check(found.length === rows, `${name} has ${found.length} rows`);
        for (const row of found) {
            const at = await row.boundingBox();
            const inside = at.y >= box.y - 1 && at.y + at.height <= box.y + box.height + 1;
            const { height } = await s.page.evaluate(() => ({ height: innerHeight }));
            s.check(inside && at.y >= 0 && at.y + at.height <= height, `${name} cuts a row`);
        }
    }

    async saved(s, file, wanted) {
        await s
            .until("the save", () => s.read("format", file) === wanted, 5000)
            .catch(() => {
                throw new Error(`${file}: ${JSON.stringify(s.read("format", file))}`);
            });
    }

    async undone(s, file, text) {
        await s.page.keyboard.press("Control+z");
        await this.saved(s, file, text);
    }

    async run(s) {
        const root = s.folder("format");
        s.repos.format = { root };
        const { LINE } = FormatFlow;
        const one = `${LINE}\n\nThe hose is new.\n\n- Sage\n- Thyme\n`;
        const crlf = one.replaceAll("\n", "\r\n");
        s.write("format", "Beds.md", one);
        s.write("format", "Windows.md", crlf);
        s.write("format", "Table.md", FormatFlow.TABLE);
        s.write("format", "Long.md", `${LINE}\n\n`.repeat(60));
        spawnSync("git", ["init", "-q", "--initial-branch=main", root]);
        await s.addRepo(root);
        await s.size([1440, 900]);

        await s.openNote("format", "Beds.md");
        for (const [name, marked] of FormatFlow.CASES) {
            await this.drag(s, "mint");
            await this.clear(s, "mint");
            await this.tool(s, name).click();
            await this.saved(s, "Beds.md", one.replace("mint", marked));
            const chosen = await s.page.evaluate(() => getSelection().toString());
            s.check(chosen === "mint", `after ${name} the selection is ${chosen}`);
            const on = await this.tool(s, name).getAttribute("aria-pressed");
            s.check(on === "true", `${name} does not show as on`);
            await this.undone(s, "Beds.md", one);
        }

        await this.drag(s, "Rake", "new.");
        await this.tool(s, "Bold").click();
        const both = one
            .replace(LINE, `**${LINE}**`)
            .replace("The hose is new.", "**The hose is new.**");
        await this.saved(s, "Beds.md", both);
        await s.shot("format-paragraphs");
        await this.undone(s, "Beds.md", one);
        await this.tool(s, "Code").click();
        await this.saved(
            s,
            "Beds.md",
            `\`\`\`\n${LINE}\n\nThe hose is new.\n\`\`\`\n\n- Sage\n- Thyme\n`,
        );
        await this.undone(s, "Beds.md", one);

        await this.drag(s, "hose");
        await s.shot("format-above");
        await this.bar(s)
            .getByRole("button", { name: /^Text style/ })
            .click();
        await s.page.waitForTimeout(200);
        await this.whole(s, "Text style", 7);
        await s.shot("format-style-menu");
        await s.page.getByRole("menuitemradio", { name: "Heading 2" }).click();
        await this.saved(s, "Beds.md", one.replace("The hose", "## The hose"));
        await this.undone(s, "Beds.md", one);
        await this.tool(s, "More").click();
        await s.page.waitForTimeout(200);
        await this.whole(s, "More", 2);
        await s.shot("format-more-menu");
        await s.page.keyboard.press("Escape");
        await this.bar(s).waitFor();
        await s.page.keyboard.press("Escape");
        await s.until("no bar after Escape", async () => (await this.bar(s).count()) === 0);

        await this.drag(s, "hose");
        await this.tool(s, "Link").click();
        await s.page.getByRole("listbox").waitFor();
        await s.page.keyboard.press("Escape");
        await this.saved(s, "Beds.md", one.replace("hose", "[[hose]]"));
        await this.undone(s, "Beds.md", one);

        await this.cell(s);

        await s.openNote("format", "Windows.md");
        await this.drag(s, "Rake", "new.");
        await this.tool(s, "Strikethrough").click();
        const struck = crlf
            .replace(LINE, `~~${LINE}~~`)
            .replace("The hose is new.", "~~The hose is new.~~");
        await this.saved(s, "Windows.md", struck);
        await this.undone(s, "Windows.md", crlf);

        await s.openNote("format", "Long.md");
        const top = await s.editor().evaluate((text) => {
            let from = text.parentElement;
            while (
                from &&
                !(
                    from.scrollHeight > from.clientHeight &&
                    /auto|scroll/.test(getComputedStyle(from).overflowY)
                )
            ) {
                from = from.parentElement;
            }
            from.scrollTop = 700;
            return from.getBoundingClientRect().top;
        });
        await s.page.waitForTimeout(400);
        const edge = await s.editor().evaluate((text, top) => {
            const line = [...text.querySelectorAll(".cm-line")].find(
                (found) => found.textContent && found.getBoundingClientRect().top >= top,
            );
            const box = line.getBoundingClientRect();
            return { x: box.left + 20, y: box.top + 10, bottom: box.bottom };
        }, top);
        await s.page.mouse.dblclick(edge.x, edge.y);
        await this.bar(s).waitFor();
        const low = await this.bar(s).boundingBox();
        s.check(low.y >= edge.bottom - 14, "at the top edge the bar is not below the words");
        await s.shot("format-below");
        await s.page.keyboard.press("Escape");
        await s.openNote("format", "Beds.md");
        await this.phone(s, one);
        await s.size(null);
        const files = NoteFiles.read(root);
        s.check(files.size === 4, "a file more or less than before");
    }

    // Two clicks on a word of a closed cell choose it, as in the text.
    async cell(s) {
        const { TABLE, CASES } = FormatFlow;
        await s.openNote("format", "Table.md");
        const note = s.page.locator(".screen:not([hidden]) div.note");
        const cell = note.locator('.cm-table [data-row="1"][data-column="0"]');
        for (const [name, mint] of CASES) {
            await cell.waitFor();
            const at = await this.place(s, "pole");
            await s.page.mouse.dblclick((at.left + at.right) / 2, (at.top + at.bottom) / 2);
            await this.bar(s).waitFor();
            const bar = await this.bar(s).boundingBox();
            s.check(
                bar.y + bar.height <= at.top || bar.y >= at.bottom,
                "the bar lies over the words of a cell",
            );
            const middle = bar.x + bar.width / 2;
            s.check(Math.abs(middle - at.left) < bar.width, "the bar is far from the cell");
            await this.tool(s, name).click();
            await this.saved(s, "Table.md", TABLE.replace("pole", mint.replace("mint", "pole")));
            const on = await this.tool(s, name).getAttribute("aria-pressed");
            s.check(on === "true", `${name} does not show as on in a cell`);
            if (name === "Strikethrough") await s.shot("format-cell");
            await this.tool(s, name).click();
            await this.saved(s, "Table.md", TABLE);
            await s.page.keyboard.press("Escape");
            await s.page.keyboard.press("Escape");
            await s.until(
                "a closed cell",
                async () => (await note.locator("textarea").count()) === 0,
            );
        }
    }

    // The tools take the place of the usual ones above the keyboard, and nothing moves.
    async phone(s, one) {
        await s.size([390, 844]);
        await s.reload();
        const bar = s.page.getByRole("toolbar", { name: "Edit" }).locator("visible=true");
        await s.editor().click();
        await bar.waitFor();
        const before = await bar.boundingBox();
        await s.shot("phone-plain");
        const at = await this.place(s, "hose");
        await s.page.mouse.dblclick((at.left + at.right) / 2, (at.top + at.bottom) / 2);
        await this.tool(s, "Italic").waitFor();
        const after = await bar.boundingBox();
        s.check(before.y === after.y && before.height === after.height, "the phone bar moved");
        for (const button of await bar.getByRole("button").all()) {
            const { width, height } = await button.boundingBox();
            s.check(width >= 44 && height >= 44, `a phone button is ${width} by ${height}`);
        }
        s.check(
            (await s.page.locator(".format-bar").count()) === 0,
            "the floating bar shows on a phone",
        );
        await this.tool(s, "Italic").click();
        await this.saved(s, "Beds.md", one.replace("hose", "*hose*"));
        await s.shot("phone-selected");
        await this.bar(s)
            .getByRole("button", { name: /^Text style/ })
            .click();
        await s.page.waitForTimeout(200);
        await this.whole(s, "Text style", 7);
        await s.shot("phone-style-menu");
        await s.page.getByRole("menuitemradio", { name: "Quote" }).click();
        await this.saved(s, "Beds.md", one.replace("The hose", "> The *hose*"));
    }
}
