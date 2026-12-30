import fs from "node:fs";

// A text file of a notebook: it is in the list, opens with colors, and a small change is saved
// with every other byte as it was.
export class CodeFileFlow {
    name = "code file";

    static FILE = "Scripts/water.py";
    static LINES = [
        "from datetime import date",
        "",
        'BEDS = ["mint", "sage", "bean"]',
        "LITRES = 4",
        "",
        "",
        "def water(bed, litres=LITRES):",
        '    """Give one bed its water."""',
        '    print(f"{date.today()} {bed}: {litres} l")',
        "",
        "",
        "for bed in BEDS:",
        "    water(bed)",
    ];

    // The file has the line ends of Windows and no last one.
    static TEXT = CodeFileFlow.LINES.join("\r\n");

    // The page says how wide it was when it loaded.
    static PAGE =
        '<h1>Four beds</h1>\n<script>document.body.append("wide " + innerWidth + ".")</script>\n';

    async run(s) {
        s.write("garden", CodeFileFlow.FILE, CodeFileFlow.TEXT);
        s.write("garden", "Scripts/beds.json", '{\n  "mint": 4\n}\n');
        s.write("garden", "Scripts/seed order.txt", "Mint, two bags\nSage, one bag\n");
        s.write("garden", "Scripts/seeds.zip", Buffer.from([80, 75, 3, 4, 0, 0, 0, 1]));
        s.write("garden", "Scripts/clip.ts", Buffer.from([71, 0, 16, 0, 255, 1]));
        await s.useRepo("garden");
        await this.list(s);
        await this.change(s);
        await this.copy(s);
        await this.refused(s);
        await this.page(s);
        await this.link(s);
        await this.cards(s);
    }

    async open(s, relative) {
        await (await s.row(relative)).click();
        await s.until(`the tab of ${relative}`, async () => {
            const tab = s.tabs().and(s.page.locator('[aria-selected="true"]'));
            return (await tab.innerText()).includes(relative.split("/").pop());
        });
    }

    async list(s) {
        await s.row("Scripts/water.py");
        const tree = s.page.getByRole("tree", { name: "Files" });
        s.check((await tree.locator('[data-path="Scripts/seeds.zip"]').count()) === 0, "a zip");
        await tree.getByText("1 file not shown").waitFor();
        await s.shot("code-list");
        await tree.getByRole("button", { name: "Show 1 file", exact: true }).click();
        await tree.locator('[data-path="Scripts/seeds.zip"]').waitFor();
        await s.shot("code-list-all");
        await tree.getByRole("button", { name: "Hide 1 file", exact: true }).click();
        s.note("a file that is no text is out of the list until Show is pressed");
    }

    async change(s) {
        const bytes = () => fs.readFileSync(s.file("garden", CodeFileFlow.FILE));
        const before = bytes();
        await this.open(s, CodeFileFlow.FILE);
        const line = s.editor().locator(".cm-line", { hasText: "LITRES = 4" });
        await line.waitFor();
        await s.page.waitForTimeout(800);
        const colors = await line.evaluate((one) =>
            [...one.querySelectorAll("span")].map((part) => getComputedStyle(part).color),
        );
        s.check(colors.length > 0, "the code has no colors");
        await line.click();
        await s.page.keyboard.press("End");
        await s.page.keyboard.press("Backspace");
        await s.page.keyboard.type("5");
        await s.shot("code-pc");
        const wanted = Buffer.from(CodeFileFlow.TEXT.replace("LITRES = 4", "LITRES = 5"));
        await s.until("the change on the disk", () => bytes().equals(wanted));
        s.check(before.length === wanted.length, "the length changed");
        s.note(`one number changed, and the other ${wanted.length - 1} bytes are as before`);
    }

    async copy(s) {
        // The system clipboard belongs to the person at this PC, so the page keeps the text.
        await s.page.evaluate(() => {
            navigator.clipboard.writeText = async (text) => void (window.copiedCode = text);
        });
        await s.page.getByRole("button", { name: "Copy all" }).click();
        await s.until("the word of the copy", () =>
            s.page.getByText("Copied", { exact: true }).isVisible(),
        );
        const copied = await s.page.evaluate(() => window.copiedCode);
        s.check(copied.includes("LITRES = 5") && copied.endsWith("water(bed)"), "the copy");
    }

    // A video can have the ending of a script.
    async refused(s) {
        await this.open(s, "Scripts/clip.ts");
        await s.page.getByText("Folium cannot show this file").waitFor();
        const now = fs.readFileSync(s.file("garden", "Scripts/clip.ts"));
        s.check(now.equals(Buffer.from([71, 0, 16, 0, 255, 1])), "the clip changed");
        s.note("a file with other bytes says that it cannot be shown, and stays as it was");
    }

    async selected(s, name) {
        await s.until(`the tab ${name}`, async () => {
            const tab = s.tabs().and(s.page.locator('[aria-selected="true"]'));
            return (await tab.innerText()).includes(name);
        });
    }

    // The code of a page is changed, and the page shows it.
    async page(s) {
        s.write("garden", "Scripts/Bed plan.html", CodeFileFlow.PAGE);
        const row = await s.row("Scripts/Bed plan.html");
        await s.menu(row, "Edit code");
        const line = s.editor().locator(".cm-line", { hasText: "Four beds" });
        await line.waitFor();
        await line.click();
        await s.page.keyboard.press("Home");
        await s.page.keyboard.type("<p>Now with sage</p>");
        await s.until("the page on the disk", () =>
            s.read("garden", "Scripts/Bed plan.html").startsWith("<p>Now with sage</p><h1>"),
        );
        await s.shot("code-of-page");
        await (await s.row("Scripts/water.py")).click();
        await (await s.row("Scripts/Bed plan.html")).click();
        const frame = s.page.locator("iframe:visible").last();
        await s.until("the change in the page", async () => {
            const inner = await (await frame.elementHandle())?.contentFrame();
            return inner?.evaluate(() => document.body.innerText.includes("Now with sage"));
        });
        s.note("Edit code changes a page, and the page shows the change");
        await this.inside(s);
    }

    async shows(s, words) {
        const frame = s.page.locator(".screen:not([hidden]) div.note iframe:visible").first();
        await s.until(`"${words}" in the page of the note`, async () => {
            const inner = await (await frame.elementHandle())?.contentFrame();
            return inner?.evaluate((wanted) => document.body.innerText.includes(wanted), words);
        });
    }

    // A note that holds the page stays open while the code of the page changes.
    async inside(s) {
        s.write("garden", "Notes/With a plan.md", "The beds.\n\n![[Bed plan.html]]\n\nEnd.\n");
        await s.page.waitForTimeout(800);
        await s.openNote("garden", "Notes/With a plan.md");
        await this.shows(s, "Now with sage");
        await (await s.row("Scripts/Bed plan.html")).click({ modifiers: ["Control"] });
        await this.selected(s, "Bed plan");
        await s.menu(await s.row("Scripts/Bed plan.html"), "Edit code");
        const line = s.editor().locator(".cm-line", { hasText: "Four beds" });
        await line.click();
        await s.page.keyboard.press("Home");
        await s.page.keyboard.type("<p>And mint</p>");
        await s.until("the second change on the disk", () =>
            s.read("garden", "Scripts/Bed plan.html").startsWith("<p>And mint</p>"),
        );
        await s.tabs().filter({ hasText: "With a plan" }).click();
        await this.shows(s, "And mint");
        const [frame] = await s.page.locator("div.note iframe:visible").elementHandles();
        const words = await (await frame.contentFrame()).evaluate(() => document.body.innerText);
        s.check(/wide [1-9]\d\d/.test(words), `the page loaded with no size: ${words}`);
        await s.shot("code-page-in-note");
        s.note("a page inside an open note shows the change too");
    }

    async link(s) {
        s.write("garden", "Notes/Water notes.md", "The script is [[water.py]].\n\nEnd.\n");
        await s.page.waitForTimeout(800);
        await s.openNote("garden", "Notes/Water notes.md");
        await s.editor().getByText("water.py").click();
        await this.selected(s, "water.py");
        await s.editor().locator(".cm-line", { hasText: "LITRES = 5" }).waitFor();
        s.note("a link in a note opens the code file");
    }

    async cards(s) {
        await s.view("Artifacts");
        const shown = s.page.locator(".screen:not([hidden])");
        const card = shown.locator("button.card", { hasText: "water.py" });
        await shown.getByRole("button", { name: "Code", exact: true }).waitFor();
        s.check((await card.count()) === 0, "a code file under All");
        await shown.getByRole("button", { name: "Code", exact: true }).click();
        await card.waitFor();
        await s.page.waitForTimeout(1200);
        await s.shot("code-cards");
        const text = shown.locator("button.card", { hasText: "seed order.txt" });
        s.check((await text.count()) === 0, "a text with no language under Code");
        await card.click();
        await this.selected(s, "water.py");
    }
}
