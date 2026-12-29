import { spawnSync } from "node:child_process";
import path from "node:path";
import { RelayServer } from "../../lib/RelayServer.mjs";

// The sync server on a phone: join in the settings, a change of the other side comes at once,
// and an edit made just before Folium leaves the screen is sent and rung. No picture is taken
// of the settings, which name the person.
export class RelayFlow {
    name = "sync server";

    static SOON = 5000;
    // Two looks that the server asks for are at least 10 s apart.
    static QUIET = 11_000;

    async run(w) {
        const relay = new RelayServer(path.join(w.folder, "relay-data"));
        let neighbor = null;
        try {
            await relay.start();
            const page = await w.phone.page();
            // The address of this computer as the emulator sees it.
            await this.join(w, page, `http://10.0.2.2:${relay.port}`, relay.invite());
            neighbor = await relay.member(relay.invite(), this.first(w), w.server.url);
            await this.comes(w, page, neighbor);
            await this.leaves(w, neighbor);
            w.sound();
        } finally {
            neighbor?.close();
            relay.stop();
        }
    }

    first(w) {
        const args = ["--git-dir", w.server.bare, "rev-list", "--max-parents=0", "main"];
        return spawnSync("git", args, { encoding: "utf8" }).stdout.trim();
    }

    async field(page, label, text) {
        await page.until(`the field ${label}`, () =>
            page.evaluate((wanted) => {
                const input = document.querySelector(`input[aria-label="${wanted}"]`);
                input?.scrollIntoView({ block: "center" });
                input?.focus();
                return !!input && document.activeElement === input;
            }, label),
        );
        await page.send("Input.insertText", { text });
    }

    async join(w, page, address, code) {
        await page.press("Files");
        await page.press("Settings");
        await this.field(page, "Server address", address);
        await this.field(page, "Invite code", code);
        await page.press("Join");
        const connected = `Connected to ${address.replace("http://", "")}`;
        await page.until(connected, async () => (await page.text()).includes(connected));
        w.say(`joined through the settings with a code: "${connected}"`);
    }

    // The note that is open shows a change of the other side soon after its ring.
    async comes(w, page, neighbor) {
        // The settings have no bar of views, so Back comes first.
        await page.press("Back");
        await page.press("Files");
        await w.file("Beds");
        const line = "From the other side";
        const shown = async () => (await page.text()).includes(line);
        await w.sleep(RelayFlow.QUIET);
        w.server.write("Beds.md", `# Beds\n\nBeans\n${line}\n`);
        await w.sleep(RelayFlow.SOON);
        w.check(!(await shown()), "the change came with no ring");
        const from = Date.now();
        await neighbor.ring();
        await w.until("the change after a ring", shown, RelayFlow.SOON);
        w.say(
            `IN   no change for ${RelayFlow.SOON} ms after the push; ` +
                `after the ring the note showed it in ${Date.now() - from} ms`,
        );
        w.picture("relay-change-came");
        // A ring of Folium in the same minute would wait at the server for the end of it.
        await w.sleep(Math.max(0, from + RelayServer.GAP - Date.now()));
    }

    async leaves(w, neighbor) {
        const heard = neighbor.rings;
        const line = "Left with a server";
        await w.edit("Beds", line);
        const from = Date.now();
        w.phone.home();
        await w.arrives(line);
        await w.until("the ring of Folium", () => neighbor.rings > heard);
        w.say(`OUT  the other member heard the ring ${Date.now() - from} ms or less after Home`);
    }
}
