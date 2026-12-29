import { WindowFlow } from "./WindowFlow.mjs";

// A mouse of the page cannot move a real window: the move loop of Windows reads the mouse of the
// system, which the desktop of a test does not have. So the flow sees that the move was asked for.
export class DragWindowFlow {
    name = "drag window";

    // The points are of the top of the sidebar, in its padding and in its row.
    async regions(s, points) {
        return s.page.evaluate(
            (list) =>
                list.map(([x, y]) => {
                    const at = document.elementFromPoint(x, y);
                    return !!at?.closest('[data-tauri-drag-region="deep"]');
                }),
            points,
        );
    }

    async run(s) {
        await s.useRepo("garden");
        const asked = [];
        const hear = (request) => {
            const command = decodeURIComponent(request.url()).split("plugin:window|")[1];
            if (command) asked.push(command);
        };
        s.page.on("request", hear);
        try {
            const count = () => asked.filter((command) => command === "start_dragging").length;
            const name = s.sidebar().getByRole("button", { name: "Search", exact: true });
            const panel = s.page.getByRole("dialog", { name: "Search" });
            const side = await s.sidebar().boundingBox();
            const box = await name.boundingBox();
            s.check(box.x === 12 && box.y === 12, `the search field stands at ${box.x}, ${box.y}`);
            const right = side.width - 6;
            const held = await this.regions(s, [
                [2, 2],
                [right, 2],
                [2, 30],
                [2, 49],
                [right, 49],
                [2, 52],
            ]);
            s.check(
                held.join() === "true,true,true,true,true,false",
                `the drag region of the top of the sidebar: ${held.join()}`,
            );

            const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
            await s.page.mouse.move(x, y);
            await s.page.mouse.down();
            await s.page.mouse.move(x + 40, y + 12, { steps: 5 });
            await s.page.mouse.up();
            await s.until("the move of the window", () => count() === 1, 3000);
            await s.page.waitForTimeout(300);
            s.check((await panel.count()) === 0, "a drag on the search field opened search");

            await name.click();
            await panel.waitFor({ timeout: 3000 });
            s.check(count() === 1, "a click on the search field asked to move the window");
            await s.page.keyboard.press("Escape");

            const before = count();
            await s.page.mouse.move(4, 4);
            await s.page.mouse.down();
            await s.page.mouse.up();
            await s.until("the move by the free space", () => count() === before + 1, 3000);

            const window = new WindowFlow();
            await s.page.mouse.dblclick(4, 4);
            const big = window.state(s, "maximized", true);
            s.check(big.maximized, "a double click on the free space did not maximize");
            await window.button(s, "Maximize").click();
            const back = window.state(s, "maximized", false);
            s.check(!back.maximized, "Maximize did not bring the window back");
        } finally {
            s.page.off("request", hear);
        }
    }
}
