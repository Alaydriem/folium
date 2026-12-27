// The planned notification comes with no network and no process of Folium.
export class PlannedFlow {
    name = "planned";
    notices = "Allow";

    async run(w) {
        await w.tap(/^Allow$/);
        await w.rename("Garden journal");
        w.phone.shell("setprop", "debug.folium.notice_ms", "20000");
        try {
            w.phone.network(false);
            await w.edit("Beds", "A day without network");
            w.phone.home();
            const left = Date.now();
            await w.sleep(4000);
            await w.endProcess();
            w.check(!w.phone.notices().length, `too early: ${w.phone.notices()}`);
            await w.until("the notification", () => w.phone.notices().length === 1, 120_000);
            const seconds = Math.round((Date.now() - left) / 1000);
            w.say(`${seconds} s after leaving, with no network: ${w.phone.notices()}`);
            // The worker of the notice started a process of its own.
            await w.endProcess();
            await w.openNotice("Garden journal");
            w.say("the tap started Folium on the Sync screen of the repo");
            w.sound();
        } finally {
            w.phone.shell("setprop", "debug.folium.notice_ms", '""');
        }
    }
}
