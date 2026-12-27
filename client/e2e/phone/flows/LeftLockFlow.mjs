// The system ended Folium while git wrote. The lock file that stays must not stop the next sync.
export class LeftLockFlow {
    name = "left lock";

    async run(w) {
        await this.leaveLocked(w, "Sent by a job past the lock");
        w.phone.network(true);
        await w.arrives("Sent by a job past the lock", 90_000);
        w.check(!this.lock(w, "ls"), "the lock is still there after the job");
        w.say("the job removed the lock");
        w.sound();

        w.phone.open();
        await w.synced();
        // The page builds its screen a moment later.
        await w.sleep(2000);
        await this.leaveLocked(w, "Sent by the window past the lock");
        w.phone.open();
        await w.until("the end of the lock", () => !this.lock(w, "ls"));
        w.say("the window removed the lock, with no network");
        w.phone.network(true);
        await w.until(
            "the text on the server",
            () => w.server.texts("Beds.md").includes("Sent by the window past the lock"),
            60_000,
        );
        await w.synced();
        w.say("the text is on the server, and the repo is in sync");
        w.sound();
    }

    async leaveLocked(w, line) {
        w.phone.network(false);
        await w.edit("Beds", line);
        w.phone.home();
        await w.sleep(4000);
        await w.endProcess();
        w.check(!w.server.texts("Beds.md").includes(line), "it arrived with no network");
        this.lock(w, "touch");
        w.check(this.lock(w, "ls"), "no lock was made");
        w.say("a lock file is in the repo, and Folium does not run");
    }

    // Whether the command found, or made, the lock file. Only a debug build lets adb in.
    lock(w, command) {
        const file = `'${w.repo.root}/.git/index.lock'`;
        return w.phone.tryAdb("shell", "run-as", w.phone.package, command, file).status === 0;
    }
}
