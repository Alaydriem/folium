// One notification says that a repo does not sync, and it goes away after a good sync.
export class NoticeFlow {
    name = "notice";
    notices = "Allow";

    async run(w) {
        await w.tap(/^Allow$/);
        await w.rename("Garden journal");
        const wanted = "Garden journal is not syncing. 1 change is only on this phone.";
        const one = () => {
            const [text, ...more] = w.phone.notices();
            w.check(!more.length, `more than one: ${more}`);
            return text === wanted;
        };

        w.server.refuse(true);
        await w.edit("Beds", "The first edit");
        w.phone.home();
        await w.until("the notification", one);
        w.say(`one notification: ${wanted}`);
        w.phone.shell("cmd", "statusbar", "expand-notifications");
        await w.sleep(1500);
        w.picture("notification");
        w.phone.shell("cmd", "statusbar", "collapse");

        w.phone.open();
        await w.sleep(1500);
        const page = await w.phone.page();
        await page.type("\nThe second edit");
        w.phone.home();
        await w.sleep(6000);
        w.check(one(), `after the second edit: ${w.phone.notices()}`);
        w.say("still one after the second edit");

        w.phone.lockScreen(true);
        try {
            w.phone.lock();
            await w.sleep(6000);
            w.phone.key("KEYCODE_WAKEUP");
            await w.sleep(2000);
            w.check(w.phone.locked(), "this is not the lock screen");
            w.picture("lock-screen");
        } finally {
            w.phone.unlock();
            await w.sleep(1500);
            w.phone.lockScreen(false);
        }

        const before = w.phone.pid();
        w.check(before, "the process ended by itself");
        const after = await w.openNotice("Garden journal");
        w.check((await after.text()).includes("Garden journal"), "the bar does not name the repo");
        w.check(w.phone.pid() === before, "the tap started a new process");
        await w.sleep(1000);
        w.picture("after-tap");
        w.say("the tap opened the Sync screen of the repo in the process that ran");

        w.server.refuse(false);
        await after.invoke("sync_now", { repo_id: w.repo.id });
        await w.until("the edit on the server", () =>
            w.server.texts("Beds.md").includes("The second edit"),
        );
        await w.until("no notification", () => !w.phone.notices().length);
        w.say("a good sync took the notification away");
        w.sound();
    }
}
