import { Finger } from "./Finger.mjs";

// The controls at the top of a block of code, by touch.
export class CodeBlockFlow {
    name = "code block";

    static NOTE = "Watering script.md";
    static TEXT =
        "# Watering script\n\nRun it each morning.\n\n```js\n" +
        'const beds = ["mint", "sage"];\nfor (const bed of beds) {\n    water(bed);\n}\n' +
        "```\n\nThen close the tap.\n\n```\nTest\n";
    static LEFT = "# Watering script\n\nRun it each morning.\n\nThen close the tap.\n";

    async run(w) {
        w.server.write(CodeBlockFlow.NOTE, CodeBlockFlow.TEXT);
        const page = await w.phone.page();
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await w.file("Watering script");
        const finger = new Finger(w, page);
        await page.until("the note", () => finger.words("water"));

        const box = await finger.words("water");
        await finger.tapAt(box.right - 2, (box.top + box.bottom) / 2);
        await w.until("the keyboard", () => finger.keyboard());
        for (const label of ["Move this code block", "Copy this code", "Delete this code block"]) {
            const at = await page.until(label, () => finger.control(label));
            const small = Math.min(at.right - at.left, at.bottom - at.top);
            w.check(small >= 43.5, `${label} is only ${small} units`);
        }
        await w.sleep(600);
        w.picture("code-cursor");

        await finger.tap("Copy this code");
        await page.until("the chosen code", async () => {
            const chosen = await finger.selected();
            return chosen.includes("const beds") && !chosen.includes("tap");
        });
        w.check(finger.keyboard(), "the keyboard closed");
        await w.sleep(600);
        w.picture("code-copied");
        await this.moved(w, page, finger);

        await finger.tap("Delete this code block");
        await this.saved(w, page, `${CodeBlockFlow.LEFT}\n\`\`\`\nTest\n`);
        w.picture("code-deleted");
        await finger.tap("Undo");
        await this.saved(w, page, CodeBlockFlow.TEXT);
        w.sound();
        w.say("the controls take a finger, and one press on Undo brings the block back");
        await this.open(w, page, finger);
        await this.typed(w, page, finger);
    }

    // A finger on the handle takes the block above the line before it.
    async moved(w, page, finger) {
        const from = await page.until("the handle", () => finger.control("Move this code block"));
        const to = await page.until("the line above", () => finger.words("Run it"));
        await finger.down((from.left + from.right) / 2, (from.top + from.bottom) / 2);
        await finger.move((from.left + from.right) / 2, to.top + 2);
        await w.sleep(400);
        w.picture("code-moving");
        await finger.up();
        const start = CodeBlockFlow.TEXT.indexOf("```js");
        const end = CodeBlockFlow.TEXT.indexOf("Then");
        const block = CodeBlockFlow.TEXT.slice(start, end);
        const wanted = CodeBlockFlow.TEXT.replace(block, "").replace("Run it", `${block}Run it`);
        await this.saved(w, page, wanted);
        await finger.tap("Undo");
        await this.saved(w, page, CodeBlockFlow.TEXT);
        w.say("a finger moves the block by its handle, and one press on Undo brings it back");
    }

    // The second block has no closing marks.
    async open(w, page, finger) {
        await finger.tap("Delete this code block");
        await this.saved(w, page, `${CodeBlockFlow.LEFT}\n\`\`\`\nTest\n`);
        const words = await page.until("the open block", () => finger.words("Test"));
        await finger.tapAt(words.right - 2, (words.top + words.bottom) / 2);
        await w.sleep(800);
        w.picture("code-open");
        await finger.tap("Delete this code block");
        await this.saved(w, page, CodeBlockFlow.LEFT);
        w.say("a block with no closing marks has room below its code, and Delete takes it");
    }

    // Typed marks get their end, and Backspace takes the empty block away.
    async typed(w, page, finger) {
        const words = await page.until("the last line", () => finger.words("tap."));
        await finger.tapAt(words.right - 1, (words.top + words.bottom) / 2);
        await w.sleep(600);
        const press = (key, times = 1) => {
            for (let left = times; left > 0; left -= 1) w.phone.key(key);
        };
        press("KEYCODE_MOVE_END");
        press("KEYCODE_ENTER", 2);
        w.phone.shell("input", "text", "'```'");
        press("KEYCODE_ENTER");
        w.phone.shell("input", "text", "mint");
        await this.saved(w, page, CodeBlockFlow.LEFT.trimEnd() + "\n\n```\nmint\n```\n");
        w.picture("code-typed");
        press("KEYCODE_DEL", 5);
        await page.until("no block", async () => {
            const args = { repo_id: w.repo.id, path: CodeBlockFlow.NOTE };
            return !(await page.invoke("open_document", args)).text.includes("```");
        });
        w.say("typed marks get their closing marks, and Backspace takes the empty block away");
    }

    async saved(w, page, wanted) {
        await page.until("the saved text", async () => {
            const args = { repo_id: w.repo.id, path: CodeBlockFlow.NOTE };
            return (await page.invoke("open_document", args)).text === wanted;
        });
    }
}
