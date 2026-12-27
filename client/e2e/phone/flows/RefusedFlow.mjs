// The person does not allow notifications: the bar in Folium still tells.
export class RefusedFlow {
    name = "refused";
    notices = "Allow";

    async run(w) {
        await w.tap(/^Don.t allow$/);
        w.server.refuse(true);
        await w.edit("Beds", "Nobody hears of this");
        w.phone.home();
        await w.sleep(8000);
        w.check(!w.phone.notices().length, `a notification: ${w.phone.notices()}`);
        w.say("no notification");

        await w.endProcess();
        w.phone.open();
        const page = await w.phone.page();
        await page.until("the bar", async () => (await page.text()).includes("not sent"));
        w.say("the bar shows");
        await w.sleep(3000);
        w.check(!(await page.text()).includes("Show a notification"), "Folium asks again");
        w.check(!w.phone.find(/^Allow$/), "Android asks again");
        w.say("no second question after the restart");
        w.sound();
    }
}
