import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Paths } from "../lib/Paths.mjs";

// The computer ends the session right after a key: the text is in the file before Folium answers.
export class SignOutFlow {
    name = "close to the clock: the end of a session";

    say(s, line) {
        this.lines.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
        s.note(line);
    }

    // Types, then sends the messages of the end of a session to the process of this run.
    async end(s, text, cancel = false, type = true) {
        if (type) {
            await s.editor().click();
            await s.page.keyboard.press("Control+End");
        }
        const script = path.join(Paths.client, "e2e/lib/signout.ps1");
        const args = ["-NoProfile", "-File", script, "-Id", String(s.app.child.pid)];
        args.push("-File", s.file("garden", "Welcome.md"), "-Text", text);
        args.push("-Cancel", cancel ? "1" : "0");
        const child = spawn("pwsh", args, { stdio: ["pipe", "pipe", "inherit"] });
        let said = "";
        child.stdout.on("data", (data) => (said += data));
        const done = new Promise((ready) => child.once("close", ready));
        await s.until("the loaded script", () => said.includes("ready"), 20000);
        if (type) await s.page.keyboard.type(text);
        const typed = Date.now();
        child.stdin.end("go\n");
        const code = await done;
        s.check(code === 0, `the script ended with ${code}`);
        const found = JSON.parse(said.trim().split("\n").pop());
        return { ...found, gap: found.sent - typed };
    }

    async run(s) {
        this.lines = [];
        try {
            await this.steps(s);
        } finally {
            fs.writeFileSync(path.join(s.shots, "signout.txt"), `${this.lines.join("\n")}\n`);
        }
    }

    check(s, found, what) {
        this.say(
            s,
            `${what}: asked ${found.gap} ms after the last key, answered after ${found.held} ms ` +
                `(second window ${found.again} ms), text in the file at the answer: ${found.saved}`,
        );
        s.check(found.gap < 1000, `the question came ${found.gap} ms after the last key`);
        s.check(found.saved, "the text is not in the file when the question is answered");
        s.check(found.answer !== 0, "Folium refused the end of the session");
    }

    async steps(s) {
        await s.openNote("garden", "Welcome.md");
        // Past the table at the end of the note, which would move typed text to a line of its own.
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.type("\n\nNotes.\n");
        this.check(s, await this.end(s, "Cancelled once.", true), "a sign-out that is cancelled");
        await s.page.waitForTimeout(500);
        s.check(s.app.child.exitCode === null, "a cancelled sign-out ended Folium");
        this.say(s, "cancelled: Folium runs on");
        this.check(s, await this.end(s, "Signing out."), "a sign-out");
        await s.until("the end of the process", () => s.app.child.exitCode !== null, 8000);
        this.say(s, `process ${s.app.child.pid} ended with no question`);
        await s.stop();
        await s.start();

        // A page that hangs: Folium waits for it one time, then not for any other window.
        await this.hang(s);
        const hung = await this.end(s, "Water", true, false);
        this.say(s, `a hung page: first answer ${hung.held} ms, second window ${hung.again} ms`);
        s.check(hung.held >= 2500 && hung.held < 4500, `the wait was ${hung.held} ms`);
        s.check(hung.again < 500, `the second window waited ${hung.again} ms`);
        await s.stop();
        await s.start();
    }

    async hang(s) {
        await s.page.evaluate(() =>
            setTimeout(() => {
                for (;;);
            }, 50),
        );
        await s.sleep(300);
    }
}
