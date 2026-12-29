import { spawnSync } from "node:child_process";

// Moves a note with the window "Move to..." by the keys, and by a drag with the mouse.
export class MoveFlow {
    name = "move files";
    // It makes notebooks of its own, so that the list of them is that of the drawings.
    bare = true;

    static NOTE = "Beds/Water plan.md";
    // A link with a path needs a change when the note moves. A name alone does not.
    static LINK = "[[Beds/Water plan]]";
    static LINKING = [
        "Beds/Herb corner.md",
        "Beds/North bed.md",
        "Beds/South bed.md",
        "Plants/Mint.md",
        "Plants/Squash.md",
        "Orchard/Apple.md",
        "Welcome.md",
    ];
    static FOLDERS = {
        Beds: ["Herb corner", "North bed", "South bed"],
        "Beds/Seedlings": ["Basil", "Leek", "Pepper", "Tomato"],
        Orchard: ["Apple", "Pear", "Plum"],
        Plants: ["Mint", "Squash"],
        "Plants/Climbers": [
            "Bean",
            "Clematis",
            "Cucumber",
            "Hop",
            "Jasmine",
            "Pea",
            "Rose",
            "Vine",
        ],
        "Plants/Seed orders": ["Autumn order", "Spring order"],
        "Plants/Seed orders/Last year": ["April order", "March order", "May order"],
        "Seasons/Spring": ["Frost dates", "Hardening off", "Sowing", "Thinning", "Weeding"],
        "Seasons/Summer": [
            "Drought",
            "Harvest",
            "Mulching",
            "Netting",
            "Pruning",
            "Shade",
            "Watering",
        ],
        Tools: ["Fork", "Hoe", "Hose", "Rake", "Shears", "Spade", "Trowel"],
        "Tools/Shed/Old seed lists": ["First list", "Second list"],
    };
    // The folders that the word "seed" finds.
    static SEEDS = {
        "Seed orders": "Plants/Seed orders",
        Seedlings: "Beds/Seedlings",
        "Old seed lists": "Tools/Shed/Old seed lists",
        "Last year": "Plants/Seed orders/Last year",
    };

    // The made-up garden of the drawings, the same on the PC and on the phone.
    static files() {
        const files = {};
        for (const [folder, names] of Object.entries(MoveFlow.FOLDERS)) {
            for (const name of names) files[`${folder}/${name}.md`] = `# ${name}\n\nMade up.\n`;
        }
        files["Welcome.md"] = "# Welcome\n\nThe garden.\n";
        for (const path of MoveFlow.LINKING) {
            files[path] += `\nSee ${MoveFlow.LINK}.\n`;
        }
        files[MoveFlow.NOTE] =
            "# Water plan\n\nThe [[North bed]] dries first, because the wall holds the heat " +
            "until midnight.\n\nWater it before sunrise, and never a little every day.\n\n" +
            "The low herbs want less.\n";
        return files;
    }

    static said(folder) {
        return `Moved to ${folder}. 7 notes link to it, and their links are updated.`;
    }

    async run(s) {
        const ids = [];
        try {
            await this.notebooks(s, ids);
            await s.size([1440, 900]);
            await s.openNote("Garden", MoveFlow.NOTE);
            await this.used(s);
            await this.keys(s);
            await this.drag(s);
            await this.escape(s);
        } finally {
            await s.size(null).catch(() => {});
            // The flows that follow have their own notebooks.
            for (const id of ids) {
                await s.app.invoke("remove_repo", { repo_id: id }).catch(() => {});
            }
            await s.reload().catch(() => {});
        }
    }

    async notebooks(s, ids) {
        const books = {
            Garden: MoveFlow.files(),
            Workshop: { "Bench.md": "# Bench\n\nMade up.\n" },
            Recipes: { "Soup.md": "# Soup\n\nMade up.\n" },
        };
        for (const [name, files] of Object.entries(books)) {
            const root = s.folder(`move/${name}`);
            s.repos[name] = { root };
            for (const [path, text] of Object.entries(files)) s.write(name, path, text);
            const git = spawnSync("git", ["init", "--initial-branch=main", root]);
            s.check(git.status === 0, "no git repo for the notebook");
            ids.push((await s.addRepo(root)).id);
        }
    }

    field(s) {
        return this.window(s).getByRole("combobox");
    }

    window(s) {
        return s.page
            .getByRole("dialog")
            .filter({ has: s.page.getByRole("listbox", { name: "Folders" }) });
    }

    // The row of the window for the folder with this name. One that was used last stands there
    // twice: at the top, and among all folders.
    folder(s, name) {
        const exact = new RegExp(`^\\s*${name}\\s*$`);
        return this.window(s)
            .getByRole("option")
            .filter({ has: s.page.locator(".name", { hasText: exact }) })
            .first();
    }

    // The row of the file list.
    entry(s, path) {
        return s.page.getByRole("tree", { name: "Files" }).locator(`[data-path="${path}"]`);
    }

    async quiet(s) {
        await s.until(
            "no message",
            async () => (await s.page.locator(".folium-toast.is-on").count()) === 0,
        );
    }

    async told(s, folder) {
        const toast = s.page.locator(".folium-toast.is-on");
        const wanted = `${MoveFlow.said(folder)}Undo`;
        await s.until(`the message for ${folder}`, async () => {
            const said = await toast.textContent();
            return said === wanted;
        });
    }

    async undo(s, path) {
        await s.page.locator(".folium-toast-action").click();
        await s.until(`${path} back`, () => s.read("Garden", path) !== null);
    }

    // Moves a note away and back three times, so that the window has folders used last.
    async used(s) {
        for (const folder of ["Tools", "Seed orders", "Summer"]) {
            await s.menu(await s.row("Welcome.md"), "Move to...");
            await this.folder(s, folder).click();
            await s.until(
                `Welcome away to ${folder}`,
                () => s.read("Garden", "Welcome.md") === null,
            );
            await this.undo(s, "Welcome.md");
        }
    }

    // All of this with the keyboard: the menu, the window and the choice.
    async keys(s) {
        await this.quiet(s);
        const row = await s.row(MoveFlow.NOTE);
        await row.focus();
        await s.page.keyboard.press("Shift+F10");
        await s.page.getByRole("menuitem", { name: "Move to..." }).waitFor();
        const onMove = () =>
            s.page.evaluate(() =>
                (document.activeElement?.getAttribute("aria-label") ?? "").startsWith("Move to..."),
            );
        for (let at = 0; at < 14 && !(await onMove()); at++) {
            await s.page.keyboard.press("ArrowDown");
        }
        s.check(await onMove(), "the keys do not reach Move to...");
        await s.page.keyboard.press("Enter");
        await this.window(s).waitFor();
        const inField = () => this.field(s).evaluate((input) => input === document.activeElement);
        await s.until("the focus in the field", inField);
        for (const key of ["Tab", "Shift+Tab"]) {
            await s.page.keyboard.press(key);
            s.check(await inField(), `${key} took the focus from the field`);
        }
        await this.folder(s, "Summer").waitFor();
        await s.page.waitForTimeout(400);
        await s.shot("pc-window");

        await s.page.keyboard.type("seed");
        await this.window(s).getByText("4 found").waitFor();
        await s.page.waitForTimeout(400);
        await s.shot("pc-words");
        const names = await this.window(s).locator("[role=option] .words .name").allInnerTexts();
        const found = names.map((name) => name.trim());
        s.note(`found for "seed": ${found.join(", ")}`);
        const wanted = Object.keys(MoveFlow.SEEDS);
        s.check(
            [...found].sort().join() === [...wanted].sort().join(),
            `the folders found: ${found.join(", ")}`,
        );
        // With words there is also the button that empties the field.
        await s.page.keyboard.press("Tab");
        const inWindow = await this.window(s).evaluate((dialog) =>
            dialog.contains(document.activeElement),
        );
        s.check(inWindow, "Tab left the window");
        await s.page.keyboard.press("Shift+Tab");
        s.check(await inField(), "Shift+Tab did not come back to the field");

        await s.page.keyboard.press("ArrowDown");
        const chosen = this.window(s).locator('[role=option][aria-selected="true"] .name');
        const name = (await chosen.innerText()).trim();
        const path = MoveFlow.SEEDS[name];
        s.check(path && name !== found[0], `Down chose ${name}`);
        await s.page.keyboard.press("Enter");
        const moved = `${path}/Water plan.md`;
        await s.until(`the note in ${path}`, () => s.read("Garden", moved) !== null);
        s.check(s.read("Garden", MoveFlow.NOTE) === null, "the note is still in Beds");
        await this.told(s, name);
        const link = `[[${path}/Water plan]]`;
        await s.until("the new link in a linking note", () =>
            s.read("Garden", "Beds/North bed.md")?.includes(link),
        );

        await this.undo(s, MoveFlow.NOTE);
        const old = MoveFlow.files()["Beds/North bed.md"];
        await s.until("the old link", () => s.read("Garden", "Beds/North bed.md") === old);
        s.note(`moved to ${path} with the keys, and back with Undo`);
    }

    async closed(s, path) {
        const row = this.entry(s, path);
        if ((await row.getAttribute("aria-expanded")) === "true") await row.click();
        await s.until(
            `${path} closed`,
            async () => (await row.getAttribute("aria-expanded")) === "false",
        );
    }

    async middle(locator) {
        const box = await locator.boundingBox();
        if (!box) throw new Error("the row is not in view");
        return [Math.round(box.x + box.width / 2), Math.round(box.y + box.height / 2)];
    }

    // Takes the row of the note with the mouse and rests on "Plants" until it opens. The button
    // stays down.
    async carry(s) {
        const { mouse } = s.page;
        const [x, y] = await this.middle(this.entry(s, MoveFlow.NOTE));
        await mouse.move(x, y);
        await mouse.down();
        await mouse.move(x + 12, y + 4, { steps: 3 });
        await mouse.move(...(await this.middle(this.entry(s, "Plants"))), { steps: 8 });
        const plants = this.entry(s, "Plants");
        await s.until(
            "Plants opened by the drag",
            async () => (await plants.getAttribute("aria-expanded")) === "true",
        );
    }

    async drag(s) {
        await this.quiet(s);
        await this.closed(s, "Plants");
        await this.carry(s);
        const [x, y] = await this.middle(this.entry(s, "Plants/Climbers"));
        await s.page.mouse.move(x, y, { steps: 6 });
        await s.page.mouse.move(x + 2, y);
        const label = s.page.getByTestId("drag-label");
        await s.until("the label names Climbers", async () =>
            (await label.innerText()).includes("to Climbers"),
        );
        const faded = s.sidebar().locator(".moving");
        s.check((await faded.count()) === 1, "the dragged row is not faded");
        await s.page.waitForTimeout(300);
        await s.shot("pc-drag");
        await s.page.mouse.up();
        const moved = "Plants/Climbers/Water plan.md";
        await s.until("the note in Climbers", () => s.read("Garden", moved) !== null);
        s.check(s.read("Garden", MoveFlow.NOTE) === null, "the note is still in Beds");
        await this.told(s, "Climbers");
        await s.until("no faded row", async () => (await faded.count()) === 0);
        s.check((await label.count()) === 0, "the label stays after the drop");
        await this.undo(s, MoveFlow.NOTE);
        s.note("a drag with the mouse moved the note to Plants / Climbers");
    }

    async escape(s) {
        await this.quiet(s);
        await this.closed(s, "Plants");
        await this.carry(s);
        await s.page.keyboard.press("Escape");
        await s.page.mouse.up();
        const plants = this.entry(s, "Plants");
        await s.until(
            "Plants closed again",
            async () => (await plants.getAttribute("aria-expanded")) === "false",
        );
        // A move would be done by now.
        await s.page.waitForTimeout(1000);
        s.check(s.read("Garden", MoveFlow.NOTE) !== null, "Esc moved the note");
        s.check(s.read("Garden", "Plants/Water plan.md") === null, "Esc moved the note to Plants");
        s.check((await s.page.getByTestId("drag-label").count()) === 0, "the label stays");
        s.check((await s.sidebar().locator(".moving").count()) === 0, "the row stays faded");
        s.note("Esc during a drag moved nothing, and Plants closed again");
    }
}
