export class GraphFlow {
    name = "arrange the graph and restart";

    async find(s, title) {
        await s.page.getByRole("button", { name: "Find a note" }).click();
        await s.page.getByRole("searchbox", { name: "Find a note" }).fill(title);
        await s.page.locator(".match").first().click();
        await s.page.waitForTimeout(1200);
    }

    // The found note sits in the middle of what the chips, the legend and its card leave free.
    middle(s) {
        return s.page.locator(".screen:not([hidden]) div.pane").evaluate((pane) => {
            const box = (part) => pane.querySelector(part).getBoundingClientRect();
            return {
                x: (box("canvas").left + box(".side").left) / 2,
                y: (box(".bar").bottom + box(".foot").top) / 2,
            };
        });
    }

    async layout(s) {
        return s.app.invoke("get_graph_layout", { repo_id: s.repos.garden.id });
    }

    // The middle of the first dot that has the color of a token, in pixels of the page.
    dot(s, color) {
        return s.page.locator(".screen:not([hidden]) div.pane canvas").evaluate((canvas, name) => {
            const { width, height } = canvas;
            const { data } = canvas.getContext("2d").getImageData(0, 0, width, height);
            const hex = getComputedStyle(canvas).getPropertyValue(`--color-${name}`).trim();
            const wanted = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));
            const is = (x, y) =>
                wanted.every((v, c) => Math.abs(data[(y * width + x) * 4 + c] - v) < 4);
            const box = canvas.getBoundingClientRect();
            const ratio = width / box.width;
            // The legend under the picture is not on the canvas, so each match is a dot.
            for (let y = 3; y < height - 3; y++) {
                for (let x = 3; x < width - 3; x++) {
                    if (is(x, y) && is(x, y + 6) && is(x - 2, y + 4) && is(x + 2, y + 4)) {
                        return { x: box.left + x / ratio, y: box.top + (y + 4) / ratio };
                    }
                }
            }
            return null;
        }, color);
    }

    // A click on a dot chooses its note, the steps show the notes near it, and a click on the
    // chosen dot opens it.
    async steps(s) {
        const at = await s.until("a dot", () => this.dot(s, "leaf"));
        const tabs = () => s.tabs().count();
        const before = await tabs();
        await s.page.mouse.click(at.x, at.y);
        await s.page.getByRole("button", { name: "Open note" }).waitFor();
        s.check((await tabs()) === before, "the first click opened the note");
        const notes = () => s.page.locator(".screen:not([hidden]) div.pane li").count();
        const all = await notes();
        await s.page.getByRole("button", { name: "1 step" }).click();
        await s.page.waitForTimeout(800);
        await s.shot("graph-one-step");
        const one = await notes();
        await s.page.getByRole("button", { name: "2 steps" }).click();
        await s.page.waitForTimeout(800);
        await s.shot("graph-two-steps");
        const two = await notes();
        s.check(one > 0 && one < two && two <= all, `in the list: ${one}, ${two}, ${all}`);
        await s.page.getByRole("button", { name: "All notes" }).click();
        await s.page.waitForTimeout(800);
    }

    async run(s) {
        await s.useRepo("garden");
        // The graph of one notebook is what is tested here.
        await s.notebook("shed", false);
        await s.view("Graph");
        const canvas = s.page.locator("canvas:visible").first();
        await canvas.waitFor();
        await s.page.getByRole("button", { name: "All notes" }).click();
        await s.page.waitForTimeout(2500);
        await this.find(s, "Greenhouse");
        const { x, y } = await this.middle(s);
        await s.page.mouse.move(x, y);
        await s.page.mouse.down();
        await s.page.mouse.move(x + 180, y + 120, { steps: 20 });
        await s.page.mouse.up();
        const placed = await s.until("a placed note in the layout", async () => {
            const found = (await this.layout(s)).placed;
            return found.length ? found : null;
        });
        s.check(
            placed.length === 1 && placed[0].path === "Tools/Greenhouse.md",
            `placed: ${placed.map((node) => node.path).join(", ")}`,
        );
        await s.shot("graph-placed");
        await s.restart();
        await s.page.locator("canvas:visible").first().waitFor();
        const after = (await this.layout(s)).placed;
        s.check(
            JSON.stringify(after) === JSON.stringify(placed),
            `after a restart the layout is ${JSON.stringify(after)}`,
        );
        await s.page.waitForTimeout(2000);
        await s.page.getByRole("button", { name: "All notes" }).click();
        await s.page.waitForTimeout(1000);
        await s.shot("graph-after-restart");
        await this.steps(s);
        await s.notebook("shed", true);
    }
}
