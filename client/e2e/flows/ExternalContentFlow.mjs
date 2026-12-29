import fs from "node:fs";
import net from "node:net";
import path from "node:path";

// A page opens with no question. A listener on this computer hears it only while external content
// is allowed, and on Windows that takes a restart, which the flow follows.
export class ExternalContentFlow {
    name = "external content";

    static PAGE = "Seed shop.html";
    static NOTE = "Welcome.md";
    static TYPED = "Typed before the restart.";
    static SWITCH = "Allow pages to load external content";
    static QUIET = 4000;

    async run(s) {
        const heard = [];
        const listener = net.createServer((socket) => {
            socket.on("error", () => {});
            // 0x16 starts the greeting of TLS. That is enough to show that the page came here.
            socket.once("data", (data) => {
                if (data[0] === 0x16) heard.push(Date.now());
                socket.destroy();
            });
        });
        await new Promise((done) => listener.listen(0, "127.0.0.1", done));
        this.lines = [];
        try {
            await this.steps(s, `127.0.0.1:${listener.address().port}`, heard);
        } finally {
            // The flows after this one start with the setting off.
            await this.off(s).catch(() => {});
            listener.close();
            fs.writeFileSync(
                path.join(s.shots, "external-content.txt"),
                `${this.lines.join("\n")}\n`,
            );
        }
    }

    async off(s) {
        const settings = await s.app.invoke("get_app_settings");
        if (!settings.external_content) return;
        await s.app.invoke("set_app_settings", {
            settings: { ...settings, external_content: false },
        });
        s.note("the flow did not end with the setting off, so it was turned off");
    }

    say(s, line) {
        this.lines.push(line);
        s.note(line);
    }

    // The window as the app page sees it.
    size(s) {
        return s.page.evaluate(() => [outerWidth, outerHeight]);
    }

    shown(s) {
        return s.page.locator(".screen:not([hidden])");
    }

    line(s, words) {
        return s.until(`the line: ${words}`, async () =>
            (await this.shown(s).getByRole("status").allInnerTexts()).includes(words),
        );
    }

    badge(s) {
        return this.shown(s).getByText("No internet access").count();
    }

    async quiet(s, heard, state) {
        const before = heard.length;
        await s.sleep(ExternalContentFlow.QUIET);
        s.check(heard.length === before, `${state}: the listener heard the page`);
        this.say(s, `${state}: heard ${heard.length - before} in ${ExternalContentFlow.QUIET} ms`);
    }

    async restart(s) {
        const before = s.app.child.pid;
        await s.dialog().getByText("Folium must restart to change this.").waitFor();
        await s.answer("Restart");
        await s.app.follow();
        await s.page.waitForSelector("main.main");
        this.say(s, `restarted: process ${before} ended, process ${s.app.child.pid} took over`);
    }

    async openPage(s) {
        await s.tabs().filter({ hasText: "Seed shop" }).click();
        await this.shown(s).locator("iframe").waitFor();
    }

    async steps(s, host, heard) {
        const { PAGE, NOTE, TYPED } = ExternalContentFlow;
        s.write(
            "garden",
            PAGE,
            `<!doctype html><title>Seed shop</title>
<body style="background:#fff;color:#222"><h1>Seed shop</h1><p>Made-up page.</p>
<script src="https://${host}/seeds.js"></script><img src="https://${host}/bean.png" alt="bean">`,
        );
        await s.page.waitForTimeout(1200);
        await s.openNote("garden", NOTE);
        await s.editor().click();
        await s.page.keyboard.press("Control+End");
        await s.page.keyboard.type(`\n${TYPED}`);
        await (await s.row(PAGE)).click({ modifiers: ["Control"] });
        await this.openPage(s);
        const size = await this.size(s);

        await this.line(s, `Blocked: ${host}`);
        const asked = await this.shown(s).getByRole("button", { name: "Run" }).count();
        s.check(asked === 0, "a question about the page");
        s.check((await this.badge(s)) === 1, "off: no badge");
        this.say(s, `off: opened with no question, line "Blocked: ${host}", badge shown`);
        await this.quiet(s, heard, "off");
        await s.shot("external-off");

        await this.shown(s).getByRole("button", { name: "Allow" }).click();
        await s.dialog().getByText("Folium must restart to change this.").waitFor();
        await this.line(s, `Blocked until restart: ${host}`);
        s.check((await this.badge(s)) === 0, "on, not restarted: the badge is there");
        await s.shot("external-question");
        await this.quiet(s, heard, "on, before the restart");
        await this.restart(s);
        s.check(
            s.read("garden", NOTE).includes(TYPED),
            "the text typed before the restart is not in the note",
        );
        this.say(s, "the open note was saved");
        const after = await this.size(s);
        // The screen is scaled, so the page can round a side one unit apart.
        const same = after.every((side, at) => Math.abs(side - size[at]) <= 1);
        s.check(same, `the window was ${size} and is ${after}`);
        this.say(s, `window size before and after: ${size.join(" x ")}, ${after.join(" x ")}`);

        await this.openPage(s);
        await s.until("a greeting at the listener", () => heard.length > 0);
        await this.line(s, `Loads from ${host}`);
        s.check((await this.badge(s)) === 0, "on: the badge is there");
        await s.page.waitForTimeout(1000);
        this.say(s, `on: heard ${heard.length}, line "Loads from ${host}", no badge`);
        await s.shot("external-on");

        await s.sidebar().getByRole("button", { name: "Settings", exact: true }).click();
        const setting = s.page.getByRole("switch", { name: ExternalContentFlow.SWITCH });
        await setting.click();
        await this.restart(s);
        const before = heard.length;
        await this.openPage(s);
        await this.line(s, `Blocked: ${host}`);
        s.check((await this.badge(s)) === 1, "off again: no badge");
        await this.quiet(s, heard, "off again, after the second restart");
        s.check(heard.length === before, "off again: the listener heard the page");
        this.say(s, `off again: line "Blocked: ${host}", badge shown, total heard ${heard.length}`);
    }
}
