import fs from "node:fs";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";

// HTML in a note: it is drawn from a list of safe elements, and the file keeps its bytes.
export class HtmlFlow {
    name = "html in a note";

    static NOTE = "Notes/Soil readme.md";
    static HEAD = [
        '<div align="center">',
        "  <h1>Soil <sub>logger</sub></h1>",
        '  <img src="../.github/bed.svg" alt="A bed" width="60%"><br>',
        '  <img src="../.github/bean.svg" alt="A bean" width="38%">',
        '  <img src="../.github/leek.svg" alt="A leek" width="38%">',
        "  <script>document.title = 'taken';</script>",
        '  <img src="nothing.png" alt="gone" onerror="document.title = \'taken\'">',
        '  <a href="Other soil.md" onclick="document.title = \'taken\'">The other note</a>',
        "</div>",
    ].join("\n");
    static TEXT = [
        HtmlFlow.HEAD,
        "",
        "Press <kbd>Ctrl</kbd> and read H<sub>2</sub>O. <looks at the camera>",
        "",
        "| Key | What |",
        "| --- | --- |",
        "| <kbd>A</kbd> | one<br>two |",
        "",
        "The end.",
        "",
    ].join("\n");

    note(s) {
        return s.page.locator(".screen:not([hidden]) div.note");
    }

    block(s) {
        return this.note(s).locator(".cm-html-block").first();
    }

    picture(s, width, height, color) {
        return (
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">` +
            `<rect width="100%" height="100%" fill="${color}"/>` +
            "<script>parent.document.title = 'taken'</script></svg>"
        );
    }

    async loaded(s, count) {
        await s.until(`${count} drawn pictures`, () =>
            this.note(s)
                .locator(".cm-html img")
                .evaluateAll(
                    (all, wanted) =>
                        all.filter((one) => one.complete && one.naturalWidth > 0).length >= wanted,
                    count,
                ),
        );
    }

    async run(s) {
        s.write("garden", ".github/bed.svg", this.picture(s, 800, 200, "#557755"));
        s.write("garden", ".github/bean.svg", this.picture(s, 300, 200, "#775555"));
        s.write("garden", ".github/leek.svg", this.picture(s, 300, 200, "#555577"));
        s.write("garden", "Notes/Other soil.md", "The other note.\n");
        s.write("garden", HtmlFlow.NOTE, HtmlFlow.TEXT);
        await s.page.waitForTimeout(800);
        const title = await s.page.title();
        await this.drawn(s);
        await this.edited(s);
        await this.linked(s);
        s.check((await s.page.title()) === title, "something in the note ran");
        await this.readme(s);
        s.check((await s.page.title()) === title, "something in the README ran");
        await this.clean(s);
    }

    // The flows after this one find the list of files as it was.
    async clean(s) {
        await s.openNote("garden", "Welcome.md");
        for (const entry of [".github", "Folium", HtmlFlow.NOTE, "Notes/Other soil.md"]) {
            fs.rmSync(s.file("garden", entry), { recursive: true, force: true });
        }
        await s.page.waitForTimeout(800);
    }

    holds(s, text) {
        return s.until("the text in the file", () => s.read("garden", HtmlFlow.NOTE) === text);
    }

    async drawn(s) {
        await s.openNote("garden", HtmlFlow.NOTE);
        await this.block(s).waitFor();
        await this.loaded(s, 3);
        const shape = await this.block(s).evaluate((block) => {
            const box = (one) => {
                const { left, top, width } = one.getBoundingClientRect();
                return { left, top, width };
            };
            return {
                whole: box(block.querySelector(".cm-html")),
                images: [...block.querySelectorAll(".cm-html-image")].map(box),
                scripts: block.querySelectorAll("script, [onerror], [onclick], [href]").length,
            };
        });
        const shown = JSON.stringify(shape);
        const [bed, bean, leek] = shape.images;
        const share = (one) => one.width / shape.whole.width;
        s.check(shape.scripts === 0, "a script or a handler is in the page");
        s.check(Math.abs(share(bed) - 0.6) < 0.03, `the first picture is not 60%: ${shown}`);
        s.check(Math.abs(share(bean) - 0.38) < 0.03, `the second is not 38%: ${shown}`);
        s.check(Math.abs(bean.top - leek.top) <= 1, `the two are not side by side: ${shown}`);
        s.check(leek.left > bean.left + bean.width - 1, `the two lie over each other: ${shown}`);

        const text = await this.note(s).innerText();
        for (const wanted of ["Press Ctrl and read", "<looks at the camera>", "The other note"]) {
            s.check(text.includes(wanted), `"${wanted}" is not shown`);
        }
        s.check(!text.includes("<kbd>"), "a tag of a sentence or a cell is shown");
        await s.page.waitForTimeout(1200);
        s.check(s.read("garden", HtmlFlow.NOTE) === HtmlFlow.TEXT, "drawing changed the file");
        await s.shot("html-note");
    }

    async edited(s) {
        const keys = s.page.keyboard;
        const images = this.block(s).locator(".cm-html-image");
        await images.first().click();
        await s.until("the chosen block", () =>
            this.block(s).evaluate((block) => block.classList.contains("cm-selected")),
        );
        await s.shot("html-chosen");
        await this.block(s).getByRole("button", { name: "Edit HTML" }).click();
        await this.note(s).getByText('<div align="center">').waitFor();
        await s.shot("html-source");
        await this.note(s).getByText("Soil <sub>logger</sub>").click();
        await keys.press("End");
        // The editor writes the end tag itself.
        await keys.type("<p>New");
        const changed = HtmlFlow.TEXT.replace("</sub></h1>", "</sub></h1><p>New</p>");
        await this.holds(s, changed);
        await this.note(s).getByText("The end.").click();
        await this.block(s).getByText("New", { exact: true }).waitFor();

        await this.loaded(s, 3);
        await images.first().click();
        await keys.press("Delete");
        await s.until("no block", async () => (await this.block(s).count()) === 0);
        await s.until("the file without the block", () => {
            const now = s.read("garden", HtmlFlow.NOTE);
            return !now.includes("<div") && now.includes("Press <kbd>Ctrl</kbd>");
        });
        await keys.press("Control+z");
        await this.block(s).waitFor();
        await this.holds(s, changed);
    }

    async linked(s) {
        await this.block(s).getByText("The other note").click();
        await s.titled("Other soil");
    }

    // The README of Folium itself, with the pictures that it names.
    async readme(s) {
        const root = path.resolve(Paths.client, "..");
        const text = fs.readFileSync(path.join(root, "README.md"), "utf8");
        s.write("garden", "Folium/README.md", text);
        const local = [...text.matchAll(/(?:src="|\]\()([^":)]+\.(?:svg|webp|png))/g)];
        for (const [, file] of local) {
            s.write("garden", `Folium/${file}`, fs.readFileSync(path.join(root, file)));
        }
        await s.page.waitForTimeout(800);
        await s.openNote("garden", "Folium/README.md");
        await this.block(s).waitFor();
        for (const width of [1000, 400]) {
            await s.size([width, 2600]);
            await s.page.waitForTimeout(2500);
            await this.loaded(s, 4);
            const left = await this.note(s).innerText();
            s.check(!/<\/?(div|img|strong|sub)\b/.test(left), `HTML shows as text at ${width}`);
            await s.shot(`html-readme-${width}`);
        }
        await s.size(null);
        const same = s.read("garden", "Folium/README.md") === text;
        s.check(same, "the README was changed");
    }
}
