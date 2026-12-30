// The controls at the top of a block of code, with the mouse.
export class CodeBlockFlow {
    name = "code block";

    static NOTE = "Notes/Watering script.md";
    static CODE = 'const beds = ["mint", "sage"];\nfor (const bed of beds) {\n    water(bed);\n}';
    static TEXT = `# Watering script\n\nRun it each morning.\n\n\`\`\`js\n${CodeBlockFlow.CODE}\n\`\`\`\n\nThen close the tap.\n`;

    async run(s) {
        s.write("garden", CodeBlockFlow.NOTE, CodeBlockFlow.TEXT);
        await s.openNote("garden", CodeBlockFlow.NOTE);
        const tools = s.editor().locator(".cm-code-tools");
        const button = (name) => tools.getByRole("button", { name, includeHidden: true });
        const looks = () => tools.evaluate((row) => getComputedStyle(row).visibility);
        // The system clipboard belongs to the person at this PC, so the page keeps the text.
        await s.page.evaluate(() => {
            navigator.clipboard.writeText = async (text) => void (window.copiedCode = text);
        });

        await s.page.mouse.move(5, 5);
        s.check((await looks()) === "hidden", "the controls show with the cursor elsewhere");
        const before = await this.tops(s);
        await s.editor().getByText("water", { exact: false }).last().hover();
        await s.until("the controls under the pointer", async () => (await looks()) === "visible");
        await s.shot("pc-code-hover");
        await s.editor().locator(".cm-line", { hasText: "water(bed)" }).click();
        await s.page.mouse.move(5, 5);
        await s.until("the controls for the cursor", async () => (await looks()) === "visible");
        s.check(this.same(before, await this.tops(s)), "a line moved when the controls came");

        await button("Copy this code").click();
        await s.until("the words of the copy", () => s.page.getByText("Code copied").isVisible());
        const copied = await s.page.evaluate(() => window.copiedCode);
        s.check(copied === CodeBlockFlow.CODE, `the copy is ${JSON.stringify(copied)}`);

        const chosen = await s.page.evaluate(() => getSelection().toString());
        s.check(chosen.includes("const beds") && !chosen.includes("tap"), `selected: ${chosen}`);
        await s.page.waitForTimeout(600);
        const bar = s.page.getByRole("button", { name: "Bold" });
        s.check(!(await bar.isVisible()), "the format bar lies over the code");
        await s.shot("pc-code-selected");

        await button("Delete this code block").click();
        const without = "# Watering script\n\nRun it each morning.\n\nThen close the tap.\n";
        await s.until(
            "the note without the block",
            () => s.read("garden", CodeBlockFlow.NOTE) === without,
        );
        await s.page.keyboard.press("Control+z");
        await s.until(
            "the block again",
            () => s.read("garden", CodeBlockFlow.NOTE) === CodeBlockFlow.TEXT,
        );
        s.note("copy, delete and one undo work, and no line moved");
        await this.moved(s, button);
        await this.typed(s);
        await this.kinds(s);
    }

    // The handle takes the block under the last line, with a frame at the place on the way.
    async moved(s, button) {
        const grip = await button("Move this code block").boundingBox();
        const last = await s
            .editor()
            .locator(".cm-line", { hasText: "close the tap" })
            .boundingBox();
        const { mouse } = s.page;
        await mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
        await mouse.down();
        await mouse.move(last.x + 200, last.y + last.height - 3, { steps: 12 });
        await s.until("the frame at the place", () =>
            s.page.locator(".cm-move-target:visible").isVisible(),
        );
        await s.shot("pc-code-move");
        await mouse.up();
        const block = `\`\`\`js\n${CodeBlockFlow.CODE}\n\`\`\``;
        const wanted = `# Watering script\n\nRun it each morning.\n\nThen close the tap.\n\n${block}\n`;
        await s.until("the moved block", () => s.read("garden", CodeBlockFlow.NOTE) === wanted);
        await s.shot("pc-code-moved");
        await s.page.keyboard.press("Control+z");
        await s.until(
            "the block in its old place",
            () => s.read("garden", CodeBlockFlow.NOTE) === CodeBlockFlow.TEXT,
        );
        s.note("the handle moves the block, and one undo brings it back");
    }

    // Marks typed by hand, then a line of code.
    async typed(s) {
        const name = "Notes/Typed code.md";
        s.write("garden", name, "Before.\n\n");
        await s.openNote("garden", name);
        await s.editor().locator(".cm-line").last().click();
        await s.page.keyboard.type("```");
        await s.page.keyboard.press("Enter");
        await s.page.keyboard.type("water(bed)");
        await s.until("the block", () => s.read("garden", name)?.includes("```\nwater(bed)\n```"));
        await s.shot("pc-code-typed");
        const line = await s.editor().locator(".cm-line", { hasText: "water(bed)" }).boundingBox();
        const box = await s
            .editor()
            .locator(".cm-codeblock")
            .evaluateAll((lines) => [
                lines[0].getBoundingClientRect().top,
                lines.at(-1).getBoundingClientRect().bottom,
            ]);
        const [above, below] = [line.y - box[0], box[1] - line.y - line.height];
        s.check(above <= 12 && Math.abs(above - below) < 1, `room ${above} above, ${below} below`);
        await s.page.keyboard.press("ArrowUp");
        await s.page.waitForTimeout(300);
        await s.shot("pc-code-marks");
        const cursor = await s.page.locator(".cm-cursor-primary:visible").boundingBox();
        s.check(cursor.x < line.x + 60, `the cursor stands at ${cursor.x}, the text at ${line.x}`);
        s.note("the code starts right at the top of its block");
    }

    // A block with no language, code that is only indented, and a block in a list.
    async kinds(s) {
        const name = "Notes/Three kinds of code.md";
        const text =
            "# Three kinds of code\n\n```\nfirst\nsecond\n```\n\nIndented:\n\n" +
            "    third\n    fourth\n\n- In a list:\n\n    ```py\n    for bed in beds:\n" +
            "        water(bed)\n    ```\n";
        s.write("garden", name, text);
        await s.openNote("garden", name);
        await s.page.waitForTimeout(500);
        await s.shot("pc-code-kinds");
        const tops = await s
            .editor()
            .locator(".cm-codeblock")
            .evaluateAll((lines) =>
                lines.map((line) => [line.textContent, line.getBoundingClientRect().height]),
            );
        const height = (words) => tops.find(([one]) => one.includes(words))[1];
        s.check(tops[0][1] <= 12, `the first line with no language is ${tops[0][1]} high`);
        s.check(height("third") <= height("second") + 2, "indented code has a gap");
        await s.editor().locator(".cm-line", { hasText: "water(bed)" }).click();
        await s.editor().getByRole("button", { name: "Copy this code" }).last().click();
        const copied = await s.page.evaluate(() => window.copiedCode);
        s.check(
            copied === "for bed in beds:\n    water(bed)",
            `the copy from a list is ${JSON.stringify(copied)}`,
        );
        s.note("the three kinds of code have the right heights, and the copy has no extra indent");
    }

    tops(s) {
        return s
            .editor()
            .locator(".cm-line")
            .evaluateAll((lines) => lines.map((line) => line.getBoundingClientRect().top));
    }

    same(one, two) {
        return one.length === two.length && one.every((top, at) => Math.abs(top - two[at]) < 1);
    }
}
