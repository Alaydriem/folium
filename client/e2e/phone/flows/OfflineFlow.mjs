// An edit with no network goes out when the network is back.
export class OfflineFlow {
    name = "offline";

    async run(w) {
        w.phone.network(false);
        await w.edit("Beds", "Written with no network");
        w.phone.home();
        await w.sleep(5000);
        const early = w.server.texts("Beds.md").includes("no network");
        w.check(!early, "the text arrived with no network");
        w.phone.network(true);
        w.say("the network is back");
        await w.arrives("Written with no network", 90_000);
        w.sound();
    }
}
