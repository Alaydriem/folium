// The system starts Folium with no window, sends the edit, and the person opens it meanwhile.
export class EndedProcessFlow {
    name = "ended process";

    async run(w) {
        await this.leaveUnsent(w, "Sent with no window");
        w.phone.network(true);
        w.say("the network is back");
        await w.arrives("Sent with no window", 90_000);
        w.check(w.phone.log().includes("a job of the system began"), "no job ran");
        w.sound();

        w.phone.open();
        await w.synced();
        // The page builds its screen a moment later.
        await w.sleep(2000);
        await this.leaveUnsent(w, "Sent while Folium opened");
        w.phone.clearLog();
        w.server.delay = 3000;
        w.phone.network(true);
        const began = "a job of the system began";
        await w.until("the job", () => w.phone.log().includes(began), 90_000);
        const process = w.phone.pid();
        w.phone.open();
        await w.phone.page();
        w.check(!w.phone.log().includes("a job of the system ended"), "the job was too fast");
        w.say("Folium opened during the job");
        w.check(w.phone.pid() === process, "Folium opened in another process");
        await w.until(
            "the text on the server",
            () => w.server.texts("Beds.md").includes("Sent while Folium opened"),
            60_000,
        );
        w.server.delay = 0;
        await w.synced();
        w.say("the text is on the server, and the repo is in sync");
        w.sound();
    }

    async leaveUnsent(w, line) {
        w.phone.network(false);
        await w.edit("Beds", line);
        w.phone.home();
        await w.sleep(4000);
        await w.endProcess();
        w.check(!w.server.texts("Beds.md").includes(line), "it arrived with no network");
    }
}
