import fs from "node:fs";
import { FileDrag } from "../lib/FileDrag.mjs";

export class AddFilesFlow {
    name = "add files";

    async run(s) {
        const before = new Set(this.files(s));
        try {
            await this.steps(s, new FileDrag(s));
        } finally {
            // The other flows use this repo too, and wait for a preview of each file they know.
            for (const path of this.files(s)) {
                if (before.has(path) || path.endsWith(".md")) continue;
                try {
                    fs.rmSync(s.file("garden", path), { force: true });
                } catch (error) {
                    // An error here must not hide the one that stopped the flow.
                    console.log(`      ${path} stays in the repo: ${error.code}`);
                }
            }
        }
    }

    // The files of the repo, without the hidden folders.
    files(s, folder = "") {
        const entries = fs.readdirSync(s.file("garden", folder), { withFileTypes: true });
        return entries
            .filter((entry) => !entry.name.startsWith("."))
            .flatMap((entry) => {
                const path = folder ? `${folder}/${entry.name}` : entry.name;
                return entry.isDirectory() ? this.files(s, path) : [path];
            });
    }

    async steps(s, drag) {
        await s.openNote("garden", "Notes/Ideas.md");
        await this.toFolder(s, drag);
        await this.toNote(s, drag);
        await this.toPage(s, drag);
        await this.phone(s, drag);
        await s.openNote("garden", "Notes/Ideas.md");
        await this.nowhere(s, drag);
    }

    async toFolder(s, drag) {
        const leaf = await drag.picture("leaf.png");
        const folder = await s.row("Tools");
        const point = await drag.point(folder);
        const data = await drag.over(point, [leaf]);
        await s.shot("add-over-folder");
        s.check(
            (await folder.getAttribute("data-drop-target")) !== null,
            "the folder does not light up",
        );
        await drag.release(point, data);
        await s.until("the picture in the folder", () =>
            fs.existsSync(s.file("garden", "Tools/leaf.png")),
        );
        s.check(
            fs.readFileSync(leaf).equals(fs.readFileSync(s.file("garden", "Tools/leaf.png"))),
            "the saved picture differs from the dropped one",
        );
        const row = s.sidebar().locator('[data-path="Tools/leaf.png"]');
        await s.until("the new row", () => row.isVisible());
        await s.page.getByText("Added leaf.png").waitFor();
        await s.page.waitForTimeout(300);
        await s.shot("add-to-folder");

        await s.page.getByRole("button", { name: "Undo" }).click();
        await s.until(
            "the picture away again",
            () => !fs.existsSync(s.file("garden", "Tools/leaf.png")),
        );

        drag.file("Site/index.html", "<p>Garden</p>");
        drag.file("Site/img/bed.svg", '<svg xmlns="http://www.w3.org/2000/svg"/>');
        drag.file("Site/.cache/old.txt", "old");
        await drag.drop(await s.row("Tools"), [drag.path("Site")]);
        await s.until("the folder with all in it", () =>
            ["Tools/Site/index.html", "Tools/Site/img/bed.svg"].every((path) =>
                fs.existsSync(s.file("garden", path)),
            ),
        );
        s.check(
            !fs.existsSync(s.file("garden", "Tools/Site/.cache")),
            "a hidden folder came along",
        );

        // The browser gives two files of one drop different names itself, so these are two drops.
        await drag.drop(await s.row("Tools"), [drag.file("one/bed.pdf", "%PDF-1.4 one")]);
        await s.page.getByText("Added bed.pdf").waitFor();
        const added = {
            "Tools/bed 2.pdf": drag.file("two/bed.pdf", "%PDF-1.4 two"),
            "Tools/seeds.html": drag.file("seeds.html", "<p>Seeds</p>"),
            "Tools/rows.csv": drag.file("rows.csv", "peas,beans"),
        };
        await drag.drop(await s.row("Tools"), Object.values(added));
        await s.page.getByText("Added 3 files").waitFor();
        for (const [path, file] of Object.entries(added)) {
            const same = fs.readFileSync(file).equals(fs.readFileSync(s.file("garden", path)));
            s.check(same, `${path} differs from the dropped file`);
        }
        await s.page.getByRole("button", { name: "Undo" }).click();
        await s.until("the three files away again", () =>
            Object.keys(added).every((path) => !fs.existsSync(s.file("garden", path))),
        );
        const kept = ["Tools/Site/index.html", "Tools/bed.pdf"];
        s.check(
            kept.every((path) => fs.existsSync(s.file("garden", path))),
            "Undo took too much",
        );
        s.check(s.read("garden", "Tools/bed.pdf") === "%PDF-1.4 one", "the older file changed");
        await this.paste(s);
    }

    // A screenshot has no name of its own, so it gets one from the clock.
    async paste(s) {
        const row = await s.row("Tools");
        await row.evaluate((element) => {
            const data = new DataTransfer();
            data.items.add(new File(["a picture"], "image.png", { type: "image/png" }));
            const init = { clipboardData: data, bubbles: true, cancelable: true };
            element.dispatchEvent(new ClipboardEvent("paste", init));
        });
        await s.until("the pasted screenshot in the folder", () =>
            fs
                .readdirSync(s.file("garden", "Tools"))
                .some((name) => /^Screenshot \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.png$/.test(name)),
        );
    }

    async toNote(s, drag) {
        const before = "# Slips\r\n\r\nTwo rows.\r\n";
        s.write("garden", "Notes/Slips.md", before);
        await s.openNote("garden", "Notes/Slips.md");
        const heading = s.editor().locator(".cm-line").first();
        await drag.drop(heading, [await drag.picture("slip.png")]);
        const saved = "# Slips\r\n![slip](.attachments/Slips.md/slip.png)\r\n\r\nTwo rows.\r\n";
        await s.until(
            "the link on its own line, with the line ends of the file",
            () => s.read("garden", "Notes/Slips.md") === saved,
        );
        await s.until("the picture drawn in the note", () =>
            s
                .editor()
                .locator("img")
                .evaluateAll((all) => all.some((image) => image.naturalWidth === 160)),
        );
        await s.shot("add-to-note");
        await s.page.keyboard.press("Control+z");
        await s.until("the text as it was", () => s.read("garden", "Notes/Slips.md") === before);
    }

    // All of the page takes files: above the text, below it, and on a page inside the note.
    async toPage(s, drag) {
        const read = () => s.read("garden", "Notes/Rows.md");
        s.write("garden", "Notes/Rows.md", "Peas here.\n\nBeans there.\n");
        fs.copyFileSync(await drag.picture("seed.png", "#c93"), s.file("garden", "Notes/seed.png"));
        await s.openNote("garden", "Notes/Rows.md");
        const lines = s.editor().locator(".cm-line");
        const note = s.page.locator(".screen:not([hidden]) .page");
        const lit = async () => (await note.getAttribute("data-drop-target")) !== null;

        const leaf = await drag.picture("row.png");
        for (const size of [
            [1440, 900],
            [820, 1180],
        ]) {
            await s.size(size);
            await s.page.waitForTimeout(500);
            const point = await drag.point(lines.first());
            const data = await drag.over(point, [leaf]);
            s.check(await lit(), "the note does not light up");
            await s.shot(`note-hover-${size[0]}`);
            await drag.cdp.send("Input.dispatchDragEvent", { type: "dragCancel", ...point, data });
            await s.until("the note dark again", async () => !(await lit()));
            s.check((await note.locator(".drop-line").count()) === 0, "the drop line stays");
        }
        await s.size(null);
        await s.page.waitForTimeout(500);

        await drag.drop(s.page.locator(".screen:not([hidden]) h1").first(), [leaf]);
        await s.until("the picture above the text", () =>
            read().startsWith("![row](.attachments/Rows.md/row.png)\nPeas"),
        );
        await s.shot("note-image");

        const html = "<!doctype html><title>Plan</title><h1>Plan of the beds</h1>";
        await drag.drop(s.page.locator(".screen:not([hidden]) .rest"), [
            drag.file("plan.html", html),
        ]);
        await s.until("the page below the text", () => read().endsWith("\n![plan](plan.html)"));
        s.check(fs.existsSync(s.file("garden", "Notes/plan.html")), "the page is not by the note");
        const frame = note.locator("iframe:visible").first();
        await frame.waitFor();
        const inner = await (await frame.elementHandle()).contentFrame();
        await s.until("the page drawn in the note", () =>
            inner.evaluate(() => document.body.innerText.includes("Plan of the beds")),
        );
        await s.shot("note-page");

        // So fast that the frame gets the drag first: nothing is added and nothing opens.
        const over = await drag.picture("over.png", "#36c");
        const [text, address, page] = [read(), s.page.url(), inner.url()];
        const windows = s.page.context().pages().length;
        await drag.drop(frame, [over]);
        await s.page.waitForTimeout(700);
        s.check(read() === text, "a fast drop on the page changed the note");
        s.check(
            s.page.url() === address && inner.url() === page,
            "a fast drop on the page opened the file",
        );
        s.check(s.page.context().pages().length === windows, "a fast drop opened a window");

        await drag.dropVia(s.page.locator(".screen:not([hidden]) h1").first(), frame, [over]);
        await s.until("a drop on the page inside the note", () =>
            read().includes("![over](.attachments/Rows.md/over.png)"),
        );

        await drag.row(await s.row("Notes/seed.png"), lines.filter({ hasText: "Beans" }));
        await s.until("the row as a link", () => read().includes("Beans there.\n[[seed.png]]\n"));
        s.check(fs.existsSync(s.file("garden", "Notes/seed.png")), "the dragged row moved away");
        s.check(
            !fs.existsSync(s.file("garden", "Notes/.attachments/Rows.md/seed.png")),
            "the dragged row was copied",
        );
        await s.shot("note-row");

        await lines.filter({ hasText: "Peas" }).click({ button: "right" });
        const attach = s.page.getByRole("menuitem", { name: "Attach file..." });
        await attach.waitFor();
        await s.page.waitForTimeout(200);
        await s.shot("menu-attach");
        const chooser = s.page.waitForEvent("filechooser");
        await attach.click();
        await (await chooser).setFiles(drag.file("list.pdf", "%PDF-1.4"));
        await s.until("the file from the menu", () =>
            /Peas.*\[list\.pdf\]\(\.attachments\/Rows\.md\/list\.pdf\)/.test(read()),
        );
    }

    // The bar above the keyboard has room for its button on a narrow phone.
    async phone(s, drag) {
        const bar = s.page.getByRole("toolbar", { name: "Edit" }).locator("visible=true");
        for (const size of [
            [390, 844],
            [360, 800],
        ]) {
            await s.size(size);
            await s.reload();
            await s.editor().locator(".cm-line").filter({ hasText: "Beans" }).click();
            await bar.waitFor();
            const buttons = await bar.getByRole("button").all();
            s.check(buttons.length === 6, `the phone bar has ${buttons.length} buttons`);
            for (const button of buttons) {
                const { x, width, height } = await button.boundingBox();
                // The browser gives sizes such as 43.999998 for 44.
                const inside = Math.round(x) >= 0 && Math.round(x + width) <= size[0];
                const whole = inside && Math.round(width) >= 44 && Math.round(height) >= 44;
                s.check(whole, `at ${size[0]} px a button is ${width} by ${height} at ${x}`);
            }
            await s.shot(`phone-attach-${size[0]}`);
        }
        await s.page.keyboard.press("End");
        const chooser = s.page.waitForEvent("filechooser");
        await bar.getByRole("button", { name: "Attach file" }).click();
        await (await chooser).setFiles(drag.file("order.pdf", "%PDF-1.4"));
        await s.until("the link of the chosen file", () =>
            s
                .read("garden", "Notes/Rows.md")
                .includes("Beans there.[order.pdf](.attachments/Rows.md/order.pdf)\n"),
        );
        await s.size(null);
        await s.reload();
    }

    // Places that take no file: a tab, the graph and an artifact.
    async nowhere(s, drag) {
        const stray = await drag.picture("stray.png", "#a48");
        const files = async () =>
            JSON.stringify(
                (await s.app.invoke("list_tree", { repo_id: s.repos.garden.id })).map(
                    (entry) => entry.path,
                ),
            );
        const before = await files();
        const address = s.page.url();
        const windows = s.page.context().pages().length;
        const refused = async (what, place, via) => {
            if (via) await drag.dropVia(via, place, [stray]);
            else await drag.drop(place, [stray]);
            await s.page.waitForTimeout(700);
            s.check(s.page.context().pages().length === windows, `after ${what} a window opened`);
            s.check(s.page.url() === address, `after ${what} the window shows ${s.page.url()}`);
            s.check(await s.page.locator("main.main").isVisible(), `after ${what} Folium is gone`);
            s.check((await files()) === before, `after ${what} a file was added`);
            s.check(
                await s.page.evaluate(
                    () => !document.documentElement.hasAttribute("data-dragging"),
                ),
                `after ${what} the page still waits for a drop`,
            );
        };

        await refused("a drop on a tab", s.tabs().first());
        await s.view("Graph");
        await refused("a drop on the graph", s.page.locator("div.pane canvas:visible").first());

        await (await s.row("Artifacts/Home/Colour mixer.html")).click({ modifiers: ["Control"] });
        const frame = s.page.locator("iframe:visible").last();
        await frame.waitFor();
        await s.page.waitForTimeout(800);
        const inner = await (await frame.elementHandle()).contentFrame();
        const page = inner.url();
        await refused("a fast drop on an artifact", frame);
        await refused("a drop on an artifact", frame, s.tabs().first());
        s.check(inner.url() === page, "the frame shows another page");
        // As a drag so fast that no other part of the page saw it.
        await drag.release(await drag.point(frame), {
            items: [],
            files: [stray],
            dragOperationsMask: 1,
        });
        await s.page.waitForTimeout(700);
        s.check(s.page.url() === address && inner.url() === page, "a fast drop opened the file");
        await s.shot("add-nowhere");
    }
}
