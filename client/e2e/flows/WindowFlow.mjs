import { spawnSync } from "node:child_process";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";
import { Screen } from "../lib/Screen.mjs";

export class WindowFlow {
    name = "window buttons and a restart with open tabs";

    // Minimized and maximized, as Windows says it of the app window of the process of this run.
    state(s, name, wanted) {
        const script = path.join(Paths.client, "e2e/lib/window.ps1");
        const args = ["-Id", String(s.app.child.pid), "-Name", name, "-Wanted", String(+wanted)];
        const done = spawnSync("pwsh", ["-NoProfile", "-File", script, ...args], {
            encoding: "utf8",
        });
        if (done.status !== 0) throw new Error("no app window of the process");
        const [minimized, maximized, after] = done.stdout.trim().split(/\s+/);
        return { minimized: minimized === "True", maximized: maximized === "True", after };
    }

    // What Windows says of the app window, or after one step with it.
    look(s, step = "look") {
        const script = path.join(Paths.client, "e2e/lib/background.ps1");
        const args = ["-NoProfile", "-File", script, "-Id", String(s.app.child.pid), "-Do", step];
        const done = spawnSync("pwsh", args, { encoding: "utf8" });
        if (done.status !== 0) return null;
        return step === "look" ? JSON.parse(done.stdout) : this.look(s);
    }

    hidden(s) {
        return this.look(s)?.visible === false;
    }

    // The window stands at the place of the last time, also after a start in which nobody moved it.
    async place(s) {
        const first = this.look(s).place;
        const { place } = this.look(s, "move");
        s.check(place !== first, `the window did not move from ${first}`);
        await s.page.waitForTimeout(1500);
        for (const time of ["first", "second"]) {
            await s.restart();
            await s.page.waitForTimeout(500);
            const now = this.look(s).place;
            s.check(now === place, `the ${time} start after ${place} has ${now}`);
        }
        s.note(`the place ${place} is kept over two starts (it was ${first})`);
    }

    button(s, name) {
        return s.page.getByRole("button", { name, exact: true });
    }

    async tabs(s) {
        const names = await s.tabs().allInnerTexts();
        const chosen = await s.tabs().and(s.page.locator('[aria-selected="true"]')).innerText();
        return JSON.stringify([names.map((name) => name.trim()), chosen.trim()]);
    }

    async run(s) {
        await this.button(s, "Maximize").click();
        const big = this.state(s, "maximized", true);
        s.check(big.maximized, "Maximize did not maximize the window");
        await this.button(s, "Maximize").click();
        const back = this.state(s, "maximized", false);
        s.check(!back.maximized, "Maximize did not bring the window back");
        await this.button(s, "Minimize").click();
        const small = this.state(s, "minimized", true);
        s.check(small.minimized, "Minimize did not minimize the window in 3 s");
        s.note(`minimized ${small.after} ms after the look began`);
        await s.page.waitForTimeout(700);

        await s.openNote("garden", "Plants/Bean.md");
        await s.view("Graph");
        await (await s.row("Artifacts/Home/Clock.html")).click({ modifiers: ["Control"] });
        await (await s.row("Welcome.md")).click({ modifiers: ["Control"] });
        await s.editor().waitFor();
        await s.page.waitForTimeout(800);
        const before = await this.tabs(s);
        // A letter that is not saved yet, then the close button at once.
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.type(" Closing now.");
        await this.button(s, "Close window").click();
        // Closing hides the window and Folium goes on. The first time it says so.
        const told = s.page.getByText("Folium stays open in the background", { exact: true });
        await told.waitFor({ timeout: 3000 }).then(
            () => s.answer("Close the window"),
            () => {},
        );
        await s.until("the text that was typed before the close", () =>
            s.read("garden", "Welcome.md").includes("Closing now."),
        );
        await s.until("a hidden window", () => this.hidden(s));
        await s.stop();
        await s.start();
        const screen = new Screen(s);
        await s.until("the same tabs", async () => (await this.tabs(s)) === before, 8000);
        let fault = "";
        await s
            .until("the chosen screen", async () => !(fault = await screen.fault()), 8000)
            .catch(() => {
                throw new Error(`after the restart: ${fault}`);
            });
        for (let at = 0; at < 4; at++) {
            await s.page.keyboard.press("Control+Tab");
            await s
                .until("a whole screen", async () => !(fault = await screen.fault()), 3000)
                .catch(() => {
                    throw new Error(`after the restart: ${fault}`);
                });
        }
        await s.shot("restart-tabs");
        await this.place(s);
    }
}
