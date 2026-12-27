// An edit on the phone reaches the server when the person asks for a sync.
export class PushFlow {
    name = "push";

    async run(w) {
        const before = w.server.pushes();
        await w.edit("Beds", "Sown on the phone");
        await w.sleep(1500);
        const page = await w.phone.page();
        await page.invoke("sync_now", { repo_id: w.repo.id });
        await w.until("the edit on the server", () =>
            w.server.texts("Beds.md")?.includes("Sown on the phone"),
        );
        // The text is there some moments before the answer ends and the server logs it.
        await w.until("a push with the answer 200", () => w.server.pushes() > before);
        const text = w.server.texts("Beds.md");
        w.check(text.startsWith("# Beds\n\nBeans\n"), `the edit changed other lines: ${text}`);
        w.say(`Beds.md on the server: ${JSON.stringify(text)}`);
    }
}
