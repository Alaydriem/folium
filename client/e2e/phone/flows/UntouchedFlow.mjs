// Folium is open and nobody touches it. A change of another device still comes in.
export class UntouchedFlow {
    name = "untouched";

    async run(w) {
        const page = await w.phone.page();
        await page.press("Beds");
        await page.until("the note", async () => (await page.text()).includes("Beans"));
        w.server.write("Beds.md", "# Beds\n\nBeans\nFrom the computer\n");
        const from = Date.now();
        await w.until(
            "the new text in the open note",
            async () => {
                // Only keeps the screen on.
                w.phone.key("KEYCODE_WAKEUP");
                w.check(w.phone.shown(), "Folium left the screen");
                return (await page.text()).includes("From the computer");
            },
            330_000,
        );
        w.say(`the new text shows after ${((Date.now() - from) / 1000).toFixed(0)} s`);
        w.sound();
    }
}
