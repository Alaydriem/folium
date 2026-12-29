export class ArtifactFlow {
    name = "artifact in a note and a tab";

    async drawn(s, frame) {
        await frame.waitFor({ timeout: 10000 });
        const inner = await (await frame.elementHandle()).contentFrame();
        await s.until("something drawn in the frame", () =>
            inner.evaluate(
                () =>
                    document.body.innerText.trim().length > 0 || !!document.querySelector("canvas"),
            ),
        );
    }

    async run(s) {
        s.write("garden", "Notes/Clock here.md", "A clock.\n\n![[Clock.html]]\n\nEnd.\n");
        await s.page.waitForTimeout(800);
        await s.openNote("garden", "Notes/Clock here.md");
        await s.page.keyboard.press("Control+Home");
        await this.drawn(
            s,
            s.page.locator(".screen:not([hidden]) div.note iframe:visible").first(),
        );
        await s.shot("artifact-in-note");

        await (await s.row("Artifacts/Home/Colour mixer.html")).click({ modifiers: ["Control"] });
        const frame = s.page.locator("iframe:visible").last();
        await s.until("the tab of the artifact", () =>
            s.page.getByRole("tab", { name: /Colour mixer/ }).isVisible(),
        );
        await s.page.waitForTimeout(800);
        await this.drawn(s, frame);
        const sandbox = await frame.getAttribute("sandbox");
        s.check(!sandbox?.includes("allow-same-origin"), `the frame has sandbox "${sandbox}"`);
        await s.shot("artifact-tab");

        // Each picture takes seconds and they are taken one at a time, so the library is that of
        // one notebook.
        await s.notebook("shed", false);
        await s.view("Artifacts");
        await s.until("the library", () =>
            s.page.getByRole("heading", { level: 1, name: "Artifacts" }).isVisible(),
        );
        // Each page of the library gets a picture. A PDF file has none.
        let missing = [];
        await s
            .until(
                "a preview of each page in the library",
                async () => {
                    // Only the cards of the library that shows: hidden tabs keep their buttons.
                    const cards = s.page.locator(".screen:not([hidden]) button.card");
                    // Previews are made for the cards that came into view.
                    await cards.evaluateAll((all) => all.forEach((card) => card.scrollIntoView()));
                    missing = await cards.evaluateAll((all) =>
                        all
                            .filter(
                                (card) =>
                                    ![...card.querySelectorAll("img")].some(
                                        (image) => image.naturalWidth > 0,
                                    ),
                            )
                            .map((card) => card.getAttribute("aria-label"))
                            .filter((label) => !label.startsWith("Seed order")),
                    );
                    return (await cards.count()) > 8 && missing.length === 0;
                },
                40000,
            )
            .catch(async (error) => {
                await s.shot("library");
                throw new Error(`${error.message}; without one: ${missing.join("; ")}`);
            });
        await s.shot("library");
    }
}
