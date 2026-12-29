import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";
import { BackgroundFlow } from "./BackgroundFlow.mjs";

// The other ways in which Folium is started and ended: by a sign-in, by another program file, and
// Quit with a page that does not answer.
export class StartsFlow {
    name = "close to the clock: other starts and Quit";

    say(s, line) {
        this.lines.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
        s.note(line);
    }

    async run(s) {
        this.lines = [];
        this.windows = new BackgroundFlow(null);
        try {
            await this.signIn(s);
            await this.otherFile(s);
            await this.silentPage(s);
        } finally {
            fs.writeFileSync(path.join(s.shots, "starts.txt"), `${this.lines.join("\n")}\n`);
        }
    }

    // As `s.start`, with what the login entry gives. No entry is written.
    async startSignedIn(s) {
        await s.stop();
        await s.start(["--signed-in"]);
        await s.page.waitForTimeout(1500);
    }

    async signIn(s) {
        const { windows } = this;
        await this.startSignedIn(s);
        s.check(!windows.window(s).visible, "the window of a start by sign-in shows");
        const seen = await windows.visibility(s);
        s.check(seen === "hidden", `the page of a hidden start says ${seen}`);
        this.say(s, `start by sign-in: window hidden, page "${seen}"`);
        windows.choose(s, BackgroundFlow.OPEN);
        await windows.look(s, "the window after Open Folium", (now) => now.visible);
        this.say(s, "Open Folium shows it");

        await s.app.invoke("restart_app").catch(() => {});
        await s.app.follow();
        await s.page.waitForTimeout(1500);
        await windows.look(s, "the window after a restart", (now) => now.visible);
        this.say(s, "a restart after a start by sign-in shows the window");

        await windows.setKeep(s, false);
        await this.startSignedIn(s);
        await windows.look(s, "the window with the setting off", (now) => now.visible);
        this.say(s, "start by sign-in with the setting off: the window shows");
        await windows.setKeep(s, true);
        const settings = await s.app.invoke("get_app_settings");
        const refused = await s.app
            .invoke("set_app_settings", {
                settings: { ...settings, start_with_system: true },
            })
            .then(
                () => "",
                (error) => String(error),
            );
        s.check(refused.includes("cannot start by itself"), "a test build wrote a login entry");
        this.say(s, "the test build refuses to turn on the start at sign-in");
    }

    // A copy of the program under the name of a later version.
    async otherFile(s) {
        const other = s.folder("Folium-8.exe");
        fs.copyFileSync(Paths.exe, other);
        this.windows.choose(s, BackgroundFlow.OPEN);
        const start = async (file) => {
            const child = spawn(file, [], { stdio: "ignore" });
            await s.until("the end of the second start", () => child.exitCode !== null, 15000);
        };
        await start(Paths.exe);
        await s.page.waitForTimeout(1000);
        s.check((await s.page.getByText("Another Folium").count()) === 0, "asked for itself");
        await start(other);
        await s.page.getByText("Another Folium was started: Folium-8.exe.").waitFor();
        await s.page.getByText("Quit this one first, then start it again.").waitFor();
        await s.shot("another-folium");
        await s.answer("Keep this one");
        s.check(s.app.child.exitCode === null, "Keep this one ended Folium");
        this.say(s, "a start of Folium-8.exe: the running one says so; the same file: no question");
        await start(other);
        await s.answer("Quit Folium");
        await this.windows.ended(s);
        this.say(s, `"Quit Folium" ended process ${s.app.child.pid}`);
    }

    async quit(s, what) {
        const asked = Date.now();
        this.windows.choose(s, BackgroundFlow.QUIT);
        await s.until("the end of the process", () => s.app.child.exitCode !== null, 12000);
        const took = Date.now() - asked;
        this.say(s, `Quit with ${what}: process ${s.app.child.pid} ended after ${took} ms`);
    }

    async silentPage(s) {
        await this.windows.again(s);
        await s.page.evaluate(() =>
            setTimeout(() => {
                for (;;);
            }, 50),
        );
        await s.sleep(300);
        await this.quit(s, "a page that hangs");

        await this.windows.again(s);
        const cdp = await s.page.context().newCDPSession(s.page);
        cdp.send("Page.crash").catch(() => {});
        await s.sleep(1000);
        await this.quit(s, "a webview process that died");
        await this.windows.again(s);
    }
}
