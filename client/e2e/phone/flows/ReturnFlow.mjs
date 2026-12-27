// A change of another device shows when the person comes back.
export class ReturnFlow {
    name = "return";

    async run(w) {
        const page = await w.phone.page();
        await page.press("Beds");
        await page.until("the note", async () => (await page.text()).includes("Beans"));
        w.phone.home();
        await w.until("Folium left the screen", () => !w.phone.shown());
        await w.sleep(2000);
        w.server.write("Beds.md", "# Beds\n\nBeans\nFrom the computer\n");
        w.phone.open();
        const from = Date.now();
        const again = await w.phone.page();
        await again.until(
            "the new text",
            async () => (await again.text()).includes("From the computer"),
            10_000,
        );
        w.say(`the new text shows after ${((Date.now() - from) / 1000).toFixed(1)} s`);
        w.sound();
    }
}
