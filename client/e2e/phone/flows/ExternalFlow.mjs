import net from "node:net";
import { Finger } from "./Finger.mjs";

// A page opens with no question. A listener on this computer hears it only while external content
// is allowed. The emulator sees this computer at 10.0.2.2.
export class ExternalFlow {
    name = "external content";

    static FILE = "Seed shop.html";
    static QUIET = 4000;

    async run(w) {
        const heard = [];
        const listener = net.createServer((socket) => {
            socket.on("error", () => {});
            // 0x16 starts the greeting of TLS. That is enough to show that the page came here.
            socket.once("data", (data) => {
                heard.push(data[0] === 0x16 ? "TLS greeting" : `byte ${data[0]}`);
                socket.destroy();
            });
        });
        await new Promise((done) => listener.listen(0, "127.0.0.1", done));
        try {
            await this.steps(w, `10.0.2.2:${listener.address().port}`, heard);
        } finally {
            listener.close();
        }
    }

    async steps(w, host, heard) {
        w.server.write(
            ExternalFlow.FILE,
            `<!doctype html><meta name="viewport" content="width=device-width"><title>Seed shop</title>
<body style="color:#ddd"><h1>Seed shop</h1><p>Made-up page.</p>
<script src="https://${host}/seeds.js"></script><img src="https://${host}/bean.png" alt="bean">`,
        );
        const page = await w.phone.page();
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await page.press("Seed shop");
        const finger = new Finger(w, page);

        await this.frame(page);
        await this.line(page, `Blocked: ${host}`);
        await w.sleep(ExternalFlow.QUIET);
        w.check(heard.length === 0, `heard with the setting off: ${heard}`);
        w.check(!/this page could|\brun\b/i.test(await page.text()), "a question about the page");
        // A change that the watcher finds late opens the page again, and then there is no frame
        // for a moment.
        await this.frame(page);
        const frames = await page.evaluate(() =>
            document.querySelector("iframe").getAttribute("sandbox"),
        );
        w.check(frames === "allow-scripts", `the sandbox is ${frames}`);
        w.say(`off: the page opened at once, sandbox ${frames}, line "Blocked: ${host}", heard 0`);
        this.shot(w, "line-off");

        await finger.tap("Allow");
        await w.until("a greeting at the listener", () => heard.length > 0);
        w.say(`on, after a touch on Allow: heard ${heard.length}, first: ${heard[0]}`);
        const settings = await page.invoke("get_app_settings");
        w.check(settings.external_content === true, "the setting is not on");
        await this.frame(page);
        await this.line(page, `Loads from ${host}`);
        w.say(`on: line "Loads from ${host}"`);
        this.shot(w, "line-on");

        await page.invoke("set_app_settings", {
            settings: { ...settings, external_content: false },
        });
        const before = heard.length;
        await page.press("Back");
        await page.press("Seed shop");
        await this.frame(page);
        await this.line(page, `Blocked: ${host}`);
        await w.sleep(ExternalFlow.QUIET);
        w.check(heard.length === before, `heard after off again: ${heard.length - before}`);
        w.say("off again, page opened again: line says Blocked, heard 0 more");
        w.sound();
    }

    frame(page) {
        return page.until("the page in its frame", () =>
            page.evaluate(() => !!document.querySelector("iframe")?.checkVisibility()),
        );
    }

    line(page, words) {
        return page.until(`the line: ${words}`, async () => (await page.text()).includes(words));
    }

    shot(w, name) {
        w.picture(name);
    }
}
