import { describe, expect, it, vi } from "vitest";
import { RestartOffer } from "../../js/app/RestartOffer";

describe("restart offer", () => {
    function offer(needed: boolean, restarts: boolean) {
        const ask = vi.fn(async () => restarts);
        const restart = vi.fn(async () => {});
        const made = new RestartOffer({ restartNeeded: async () => needed }, { ask }, restart);
        return { made, ask, restart };
    }

    const change = () =>
        document.body.dispatchEvent(new CustomEvent(RestartOffer.CHANGED, { bubbles: true }));

    it("asks after a change that the window cannot follow, and restarts on Restart", async () => {
        const { made, ask, restart } = offer(true, true);
        const stop = made.attach(document);
        change();

        await vi.waitFor(() => expect(restart).toHaveBeenCalledOnce());
        expect(ask).toHaveBeenCalledWith(
            expect.objectContaining({
                body: "Folium must restart to change this.",
                action: "Restart",
                cancel: "Later",
            }),
        );
        stop();
    });

    it("stays on Later", async () => {
        const { made, ask, restart } = offer(true, false);
        await made.offer();

        expect(ask).toHaveBeenCalledOnce();
        expect(restart).not.toHaveBeenCalled();
    });

    it("asks nothing when the window follows the setting", async () => {
        const { made, ask } = offer(false, true);
        await made.offer();

        expect(ask).not.toHaveBeenCalled();
    });
});
