export class GraphMapFlow {
    name = "open islands and go inside folders on the map";

    pane(s, part = "") {
        return s.page.locator(`.screen:not([hidden]) div.pane ${part}`.trim());
    }

    // The names of what the picture shows.
    shown(s) {
        return this.pane(s, "nav.list .note").allInnerTexts();
    }

    async names(s) {
        await s.page.waitForTimeout(700);
        return (await this.shown(s)).sort().join(", ");
    }

    // An island or a note by its name, from the list for the keyboard.
    async press(s, name) {
        const exact = new RegExp(`^\\s*${name}\\s*$`);
        await this.pane(s, "nav.list button.note").filter({ hasText: exact }).press("Enter");
    }

    path(s) {
        return s.page.getByRole("navigation", { name: "Folder of the map" });
    }

    async up(s, index) {
        await this.path(s).locator("button.up").nth(index).click();
    }

    cursor(s) {
        return this.pane(s, "canvas").evaluate((canvas) => canvas.style.cursor);
    }

    // A point well inside an island: the pointer is a hand there and on each side of it.
    async island(s) {
        const box = await this.pane(s, "canvas").boundingBox();
        const step = 24;
        const hand = new Set();
        for (let y = 120; y < box.height - 60; y += step) {
            for (let x = 40; x < box.width - 40; x += step) {
                await s.page.mouse.move(box.x + x, box.y + y);
                if ((await this.cursor(s)) !== "pointer") continue;
                hand.add(`${x} ${y}`);
                const [left, up] = [x - step, y - step];
                const around = [`${left} ${y}`, `${x} ${up}`, `${left} ${up}`];
                if (around.every((point) => hand.has(point))) {
                    return { x: box.x + x - step / 2, y: box.y + y - step / 2 };
                }
            }
        }
        return null;
    }

    // The lowest point that can be dragged. The name of an open island is at its top, so this is
    // a dot when the level has no single notes. The page does the search: one call for each point
    // takes minutes.
    async dot(s) {
        const found = await this.pane(s, "canvas").evaluate((canvas) => {
            const box = canvas.getBoundingClientRect();
            for (let y = box.height - 60; y > 120; y -= 6) {
                for (let x = 40; x < box.width - 40; x += 6) {
                    const at = { clientX: box.x + x, clientY: box.y + y };
                    const move = { ...at, pointerId: 1, pointerType: "mouse", bubbles: true };
                    canvas.dispatchEvent(new PointerEvent("pointermove", move));
                    if (canvas.style.cursor === "grab") return { x: at.clientX, y: at.clientY };
                }
            }
            return null;
        });
        if (!found) return null;
        await s.page.mouse.move(found.x, found.y);
        return (await this.cursor(s)) === "grab" ? found : null;
    }

    async drag(s, from, x, y) {
        await s.page.mouse.move(from.x, from.y);
        await s.page.mouse.down();
        await s.page.mouse.move(from.x + x, from.y + y, { steps: 12 });
        await s.page.mouse.up();
    }

    async places(s) {
        const layout = await s.app.invoke("get_graph_layout", { repo_id: s.repos.garden.id });
        return layout.placed.filter((node) => node.path.endsWith("/"));
    }

    // The places of single dots end with the number of folders of their island.
    async dots(s) {
        return (await this.places(s)).filter((node) => /\.md\/\d+\/$/.test(node.path));
    }

    async run(s) {
        await s.useRepo("garden");
        // The graph of one notebook is what is tested here.
        await s.notebook("shed", false);
        await s.view("Graph");
        await this.pane(s, "canvas").waitFor();
        await s.page.waitForTimeout(1200);
        const start = await this.names(s);
        s.check(start.includes("Orchard") && !start.includes("Mint"), `at the start: ${start}`);
        await s.shot("map");

        const at = await s.until("an island", () => this.island(s));
        await s.page.mouse.dblclick(at.x, at.y);
        const clicked = await this.names(s);
        s.check(clicked !== start, "a click on an island changes nothing");
        const chosen = await s.page.getByRole("button", { name: "Open note" }).count();
        s.check(chosen === 0, "a double click chose a note");
        await s.restart();
        await this.pane(s, "canvas").waitFor();
        await s.page.waitForTimeout(1200);

        await this.press(s, "Orchard");
        const trees = await this.names(s);
        s.check(trees === "Apples, Pears", `inside Orchard: ${trees}`);
        await this.press(s, "Apples");
        const apples = await this.names(s);
        s.check(apples.includes("Russet") && apples.includes("Codlin"), `in Apples: ${apples}`);
        await s.shot("map-open");

        const dot = await s.until("a dot", () => this.dot(s));
        await this.drag(s, dot, 14, 10);
        const moved = await s.until("the place of a dot", async () => {
            const found = await this.dots(s);
            return found.length ? found : null;
        });
        s.check(moved.length === 1, `${moved.length} dot places`);
        s.check((await this.places(s)).length === 1, "the island moved with its dot");
        await s.shot("map-dot");

        await this.up(s, 1);
        const skipped = await this.names(s);
        s.check(skipped === "Trees", `the skipped folder shows ${skipped}`);
        await s.shot("map-skipped");
        await this.up(s, 0);
        s.check((await this.names(s)) === start, "the way back shows another map");

        const from = await s.until("an island", () => this.island(s));
        await this.drag(s, from, -90, 40);
        const placed = await s.until("the saved places", async () => {
            const found = await this.places(s);
            return found.length > 1 ? found : null;
        });
        const level = placed.length - moved.length;
        const count = start.split(", ").length;
        s.check(level === count, `${level} places of ${count}`);
        await s.shot("map-dragged");
        await s.restart();
        await this.pane(s, "canvas").waitFor();
        s.check(JSON.stringify(await this.places(s)) === JSON.stringify(placed), "places changed");

        await s.menu(await s.row("Orchard/Trees/Apples"), "Show on map");
        const asked = await this.names(s);
        s.check(asked.includes("Russet") && asked.includes("Pears"), `show on map: ${asked}`);
        await s.shot("map-asked");

        const before = (await this.dots(s)).length;
        await s.page.getByRole("button", { name: "Reset layout" }).click();
        await s.until("no dot places", async () => (await this.dots(s)).length === 0);
        await s.shot("map-reset");
        await s.page.getByRole("button", { name: "Undo" }).click();
        await s.until("the places after Undo", async () => (await this.dots(s)).length === before);
        await s.page.getByRole("button", { name: "Reset layout" }).click();
        await s.until("no dot places again", async () => (await this.dots(s)).length === 0);
        await this.up(s, 0);
        await s.page.getByRole("button", { name: "Reset layout" }).click();
        await s.until("no saved places", async () => (await this.places(s)).length === 0);
        await s.notebook("shed", true);
    }
}
