// An edit goes out when the person locks the phone.
export class LockedFlow {
    name = "locked";

    async run(w) {
        await w.edit("Beds", "Then the screen went dark");
        w.phone.lock();
        await w.arrives("Then the screen went dark");
        w.check(!w.phone.awake(), "the screen came on");
        w.say("the screen is still dark");
        w.phone.unlock();
        w.sound();
    }
}
