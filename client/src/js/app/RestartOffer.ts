import type { Confirm } from "./overlay/Confirm";
import type { Api } from "./services/Api";

/**
 * Asks to restart after a change of the external content setting that the window cannot follow.
 * Who changes the setting raises `CHANGED` on an element of the page.
 */
export class RestartOffer {
    static readonly CHANGED = "folium:external-content";

    constructor(
        private readonly api: Pick<Api, "restartNeeded">,
        private readonly confirm: Pick<Confirm, "ask">,
        private readonly restart: () => Promise<void>,
    ) {}

    /** Gives the way to stop. */
    attach(target: EventTarget): () => void {
        const changed = () => void this.offer();
        target.addEventListener(RestartOffer.CHANGED, changed);
        return () => target.removeEventListener(RestartOffer.CHANGED, changed);
    }

    async offer(): Promise<void> {
        if (!(await this.api.restartNeeded())) return;
        const restart = await this.confirm.ask({
            title: "Restart Folium?",
            body: "Folium must restart to change this.",
            action: "Restart",
            cancel: "Later",
        });
        if (restart) await this.restart();
    }
}
