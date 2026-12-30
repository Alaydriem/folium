import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { TargetKinds } from "../../../components/shell/TargetKinds";
import type { LinkAnswer, LinkPlace } from "../../bindings";
import type { OverlayStore } from "../overlay/OverlayStore";
import type { Toast } from "../overlay/Toast";
import type { Api } from "../services/Api";
import type { ApiEvents } from "../services/ApiEvents";
import type { TabManager } from "../TabManager";
import type { LinkQuestion } from "./LinkQuestion";

/** A link from another app: it shows its file, or says why not. It changes nothing. */
export class LinkArrival {
    // A longer name in a message is cut. Any web page chooses the names of a link.
    private static readonly NAME_LENGTH = 60;

    // The links in the order they came, and the latest of them that had its answer.
    private came = 0;
    private answered = 0;
    private heard: UnlistenFn | null = null;
    private stopped = false;

    constructor(
        private readonly api: Api,
        private readonly events: ApiEvents,
        private readonly tabs: TabManager,
        private readonly overlays: OverlayStore,
        private readonly toast: Toast,
        private readonly question: LinkQuestion,
    ) {}

    /** Call when the list of notebooks was read and the kept tabs are back. */
    async start(): Promise<void> {
        const heard = await this.events.onOpenLink(() => void this.take());
        if (this.stopped) return heard();
        this.heard = heard;
        // A link can also have started Folium.
        await this.take();
    }

    stop(): void {
        this.stopped = true;
        this.heard?.();
        this.heard = null;
    }

    /** Shows where a link leads, unless a later one had its answer first. */
    async follow(found: Promise<LinkAnswer | null>): Promise<void> {
        const link = ++this.came;
        try {
            const answer = await found;
            if (!answer || link < this.answered) return;
            this.answered = link;
            await this.show(answer);
        } catch {
            if (link >= this.answered) {
                this.answered = link;
                this.toast.tell("Could not open the link.");
            }
            // The error can hold a name or a path, so it is not logged.
            await warn("a link did not open");
        }
    }

    private async show(answer: LinkAnswer): Promise<void> {
        // The last link counts.
        this.question.close();
        switch (answer.kind) {
            case "Found":
                return this.open(answer.place);
            case "Several": {
                const place = await this.question.ask(answer);
                if (place) await this.open(place);
                return;
            }
            case "NoFile":
                return this.toast.tell(
                    `${LinkArrival.short(answer.name)} is not in ` +
                        `${LinkArrival.short(answer.notebook)}. ` +
                        "It may have a new name or place, or it did not sync yet.",
                );
            case "NoNotebook":
                return this.toast.tell(
                    "This device has no notebook with the name " +
                        `${LinkArrival.short(answer.notebook)}.`,
                );
            case "Unreadable":
                return this.toast.tell("Folium cannot read this link.");
        }
    }

    private take(): Promise<void> {
        return this.follow(this.api.takeOpenLink());
    }

    private static short(name: string): string {
        const signs = Array.from(name);
        if (signs.length <= LinkArrival.NAME_LENGTH) return name;
        return `${signs.slice(0, LinkArrival.NAME_LENGTH - 1).join("")}\u2026`;
    }

    private async open({ repo_id, path, kind }: LinkPlace): Promise<void> {
        // A folder comes only when it is marked as one artifact.
        const screen = kind === "Folder" ? "set" : TargetKinds.of(kind);
        // What lies over the page would hide the file. A message alone leaves it.
        if (screen || kind === "Pdf") this.overlays.giveWay();
        if (screen) {
            return this.tabs.open({ kind: screen, repoId: repo_id, path }, { newTab: true });
        }
        const name = LinkArrival.short(path.slice(path.lastIndexOf("/") + 1));
        if (kind !== "Pdf") return this.toast.tell(`Folium cannot show ${name}.`);
        try {
            await this.api.openExternal(repo_id, path);
        } catch {
            this.toast.tell(`Could not open ${name}.`);
            await warn("a linked file did not open", { repo_id });
        }
    }
}
