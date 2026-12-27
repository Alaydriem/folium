// Back on the first screen leaves Folium, and the process stays for the sync.
export class BackFlow {
    name = "back";

    async run(w) {
        const process = w.phone.pid();
        await w.edit("Beds", "Left with Back");
        let presses = 0;
        await w.until("another app on the screen", async () => {
            if (!w.phone.shown()) return true;
            w.check(presses < 8, "Back does not leave Folium");
            w.phone.back();
            presses++;
            await w.sleep(700);
            return !w.phone.shown();
        });
        w.say(`Back left Folium after ${presses} presses`);
        await w.arrives("Left with Back");
        w.check(w.phone.pid() === process, "the process ended");
        w.sound();
    }
}
