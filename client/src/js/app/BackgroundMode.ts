import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { FlushRegistry } from "../../components/shell/FlushRegistry";
import type { WindowPort } from "../../components/shell/WindowPort";
import type { Confirm } from "./overlay/Confirm";
import type { Api } from "./services/Api";
import { AppStore } from "./services/AppStore";
import type { TabManager } from "./TabManager";

/** What closing the window and Quit do. Each saves the open notes and tabs first. */
export class BackgroundMode {
    static readonly TOLD = "told_background";

    private closing: Promise<void> | null = null;
    private quitting: Promise<void> | null = null;
    private telling: Promise<void> | null = null;

    constructor(
        private readonly api: Pick<Api, "windowStays" | "hideWindow" | "showWindow" | "quitApp">,
        private readonly window: Pick<WindowPort, "destroy">,
        private readonly confirm: Pick<Confirm, "ask">,
        private readonly flushes: Pick<FlushRegistry, "flushAll">,
        private readonly tabs: Pick<TabManager, "saved">,
        private readonly mac: boolean,
    ) {}

    /** Hides the window while Folium goes on in the background, else ends it. */
    close(): Promise<void> {
        this.closing ??= this.hideOrEnd().finally(() => (this.closing = null));
        return this.closing;
    }

    /** Saves, then ends Folium and its sync. */
    quit(): Promise<void> {
        this.quitting ??= this.end(() => this.api.quitApp()).finally(() => (this.quitting = null));
        return this.quitting;
    }

    /** Another program file was started, and this one took its start. */
    anotherStarted(name: string): Promise<void> {
        this.telling ??= this.tellOf(name).finally(() => (this.telling = null));
        return this.telling;
    }

    /** Saves, then does `end`. Nothing ends when the person keeps a change that was not saved. */
    async end(end: () => Promise<void>): Promise<void> {
        if (await this.save()) await end();
    }

    private async hideOrEnd(): Promise<void> {
        const stays = await this.api.windowStays().catch(() => false);
        if (!(await this.save(stays))) return;
        if (!stays) return this.window.destroy();
        if (await this.told()) await this.api.hideWindow();
    }

    private async tellOf(name: string): Promise<void> {
        await this.show();
        // A question about a text that is nowhere else is answered first.
        await this.flushes.flushAll().catch(() => {});
        const quit = await this.confirm.ask({
            title: `Another Folium was started: ${name}.`,
            body: "Quit this one first, then start it again.",
            action: "Quit Folium",
            cancel: "Keep this one",
        });
        if (quit) await this.quit();
    }

    // `hides` says that the window only hides after this, and the text stays in memory.
    private async save(hides = false): Promise<boolean> {
        try {
            await this.flushes.flushAll();
        } catch {
            await this.show();
            const close = await this.confirm.ask({
                title: "Close without saving?",
                body: hides
                    ? "Folium could not save a change. " +
                      "It is lost if Folium ends or you sign out before it is saved."
                    : "Folium could not save a change.",
                action: "Close",
                cancel: "Keep it open",
                danger: true,
            });
            if (!close) return false;
        }
        await this.tabs.saved();
        return true;
    }

    // The first time, the person reads where Folium goes before the window goes away. False keeps
    // the window open.
    private async told(): Promise<boolean> {
        const store = await AppStore.load();
        if (await store.get<boolean>(BackgroundMode.TOLD)) return true;
        await this.show();
        const close = await this.confirm.ask({
            title: "Folium stays open in the background",
            body:
                "It keeps syncing your notes. To open or quit it, use its icon " +
                `${this.mac ? "in the menu bar" : "next to the clock"}. ` +
                "You can change this in the settings.",
            action: "Close the window",
            cancel: "Keep it open",
        });
        if (!close) return false;
        await store.set(BackgroundMode.TOLD, true);
        await store.save();
        return true;
    }

    // A window that is hidden or minimized would show no question.
    private show(): Promise<void> {
        return this.api
            .showWindow()
            .catch((error) => warn("the window did not show", { error: String(error) }));
    }
}
