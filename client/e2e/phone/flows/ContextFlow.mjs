import { Phone } from "../Phone.mjs";

// A process with no window reads the token, and Folium opens in that process later.
export class ContextFlow {
    name = "context";

    async run(w) {
        const first = w.phone.pid();
        w.phone.home();
        await this.read(w);
        w.check(w.phone.pid() === first, "another process answered");
        w.say(`window first: token read: true, process ${first}`);
        this.sound(w);
        w.keep("window-first");

        await w.until("the end of the process", () => {
            w.phone.endProcess();
            return !w.phone.pid();
        });
        w.phone.clearLog();
        await this.read(w);
        const second = w.phone.pid();
        w.check(second && second !== first, "no new process");
        w.say(`job first: token read: true, process ${second}`);

        w.phone.open();
        const page = await w.phone.page();
        const state = await page.invoke("get_sync_state", { repo_id: w.repo.id });
        w.say(`Folium is open, and the state of its repo is ${state.kind}`);
        w.check(w.phone.pid() === second, "Folium opened in another process");
        this.sound(w);
        w.keep("job-first");
    }

    async read(w) {
        const receiver = `${Phone.PACKAGE}/${Phone.PACKAGE}.sync.TokenCheckReceiver`;
        w.phone.shell("am", "broadcast", "-n", receiver);
        await w.until("token read: true", () => {
            const log = w.phone.log();
            w.check(!log.includes("token read: false"), "token read: false");
            return log.includes("token read: true");
        });
    }

    sound(w) {
        const log = w.phone.log();
        w.check(log.includes("same folders: true"), "not seen: same folders: true");
        for (const bad of ["FATAL", "Fatal signal", "panicked at", "same folders: false"]) {
            w.check(!log.includes(bad), `in the log: ${bad}`);
        }
        w.say("same folders: true, no FATAL, no panic");
    }
}
