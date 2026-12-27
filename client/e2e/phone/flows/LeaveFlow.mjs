// An edit goes out when the person leaves at once.
export class LeaveFlow {
    name = "leave";

    async run(w) {
        await w.edit("Beds", "Left at once");
        w.phone.home();
        await w.arrives("Left at once");
        w.sound();
    }
}
