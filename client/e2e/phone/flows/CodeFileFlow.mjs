import { Finger } from "./Finger.mjs";

// A text file on the phone: the list, reading, one small change with the keys above the keyboard,
// and the cards in Artifacts.
export class CodeFileFlow {
    name = "code file";

    static FILE = "Scripts/water.py";
    static TEXT =
        "from datetime import date\n\n" +
        'BEDS = ["mint", "sage", "bean"]\nLITRES = 4\n\n\n' +
        'def water(bed, litres=LITRES):\n    """Give one bed its water."""\n' +
        '    print(f"{date.today()} {bed}: {litres} l")\n\n\n' +
        "for bed in BEDS:\n    water(bed)";

    async run(w) {
        w.server.write(CodeFileFlow.FILE, CodeFileFlow.TEXT);
        w.server.write("Scripts/labels.mjs", 'export const labels = ["Mint", "Sage"];\n');
        w.server.write("Scripts/seed order.txt", "Mint, two bags\nSage, one bag\n");
        w.server.write("Scripts/seeds.zip", Buffer.from([80, 75, 3, 4, 0, 0, 0, 1]));
        w.server.write("Scripts/labels.docx", Buffer.from([80, 75, 3, 4, 0, 0, 0, 2]));
        const page = await w.phone.page();
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await w.synced();
        const finger = new Finger(w, page);
        await page.press("Files");
        await this.row(page, "Scripts");
        await page.until("the line of the hidden files", () =>
            this.said(page, "2 files not shown"),
        );
        await w.sleep(800);
        w.picture("code-list");

        await this.row(page, "water.py");
        // The colors cut a line into parts, so one word is looked for.
        await page.until("the code", () => finger.words("LITRES"));
        await w.sleep(1200);
        w.picture("code-read");

        const box = await finger.words("LITRES");
        await finger.tapAt(box.right + 80, (box.top + box.bottom) / 2);
        await w.until("the keyboard", () => finger.keyboard());
        await w.sleep(800);
        for (const label of ["Tab", "Braces", "Brackets", "Undo"]) {
            const at = await page.until(label, () => finger.control(label));
            const wide = at.right - at.left;
            const high = at.bottom - at.top;
            // All nine keys stand in one row, so a key is less wide than high.
            w.check(wide >= 35.5 && high >= 43.5, `${label} is only ${wide} by ${high} units`);
        }
        w.picture("code-edit");
        await finger.tap("Brackets");
        await this.saved(w, page, (text) => text.includes("()"));
        w.check(finger.keyboard(), "the keyboard closed");
        await finger.tap("Undo");
        await this.saved(w, page, (text) => text === CodeFileFlow.TEXT);
        w.say("a key writes both brackets, and Undo gives the file back as it was");

        await finger.tap("Back");
        await w.sleep(800);
        await page.press("Artifacts");
        await page.press("Code");
        await page.until("the card", () => this.said(page, "water.py"));
        await w.sleep(1500);
        w.picture("code-cards");
        w.sound();
    }

    row(page, name) {
        return page.until(`the row ${name}`, () =>
            page.evaluate((wanted) => {
                const row = [...document.querySelectorAll("section.files [role=treeitem]")].find(
                    (one) => one.checkVisibility() && one.innerText.trim().startsWith(wanted),
                );
                row?.click();
                return !!row;
            }, name),
        );
    }

    said(page, words) {
        return page.evaluate((wanted) => document.body.innerText.includes(wanted), words);
    }

    async saved(w, page, holds) {
        await page.until("the saved text", async () => {
            const args = { repo_id: w.repo.id, path: CodeFileFlow.FILE };
            return holds((await page.invoke("open_document", args)).text);
        });
    }
}
