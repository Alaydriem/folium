// The system stops a job in the middle, and tries it again.
export class StoppedJobFlow {
    name = "stopped job";

    async run(w) {
        const count = (words) => w.phone.log().split(words).length - 1;
        const began = () => count("a job of the system began");
        const ended = () => count("a job of the system ended");

        w.phone.network(false);
        await w.edit("Beds", "Sent by a later try");
        w.phone.home();
        await w.sleep(4000);
        await w.endProcess();
        w.phone.clearLog();
        // The first try finds no server, so the next one runs when the network is steady.
        await w.server.stop();
        w.phone.network(true);
        await w.until("the end of the first try", () => ended() === 1, 90_000);
        w.say("the first try found no server");

        w.server.delay = 60_000;
        await w.server.start();
        await w.until("the second try", () => began() === 2, 180_000);
        await w.sleep(3000);
        w.check(ended() === 1, "the second try did not wait for the server");

        const from = Date.now();
        w.say(`jobscheduler: ${this.stop(w).trim()}`);
        await w.until("the end of the run", () => ended() === 2, 20_000);
        w.say(`the run ended ${((Date.now() - from) / 1000).toFixed(1)} s after the stop`);
        w.check(count("stopped=true") === 1, "the run did not hear of the stop");
        w.check(!w.server.texts("Beds.md").includes("later try"), "it arrived too early");

        w.server.delay = 0;
        await w.arrives("Sent by a later try", 300_000);
        w.check(began() >= 3, "no try after the stop");
        w.sound();
    }

    // WorkManager has a namespace of its own for its jobs.
    stop(w) {
        const space = "androidx.work.systemjobscheduler";
        return w.phone.shell("cmd", "jobscheduler", "timeout", "-n", space, w.phone.package);
    }
}
