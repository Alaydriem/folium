import type { ShellServices } from "../../../components/shell/ShellServices";
import type { TreeEntry } from "../../bindings";
import { FileActions } from "../FileActions";
import { AppStore } from "../services/AppStore";

/** What gives a file to something outside Folium: the browser, a program or a window of files. */
export class OutsideActions {
    private static readonly BROWSER_WARNED = "browser-warned";

    private readonly actions: FileActions;

    constructor(private readonly services: ShellServices) {
        this.actions = new FileActions(services);
    }

    async openInBrowser(repoId: string, path: string): Promise<void> {
        const warned = await this.warned(
            "Open in browser",
            "Open in browser",
            "In your browser, this page can use the internet.",
        );
        if (!warned) return;
        await this.actions.attempt("Could not open the browser.", repoId, () =>
            this.services.api.openExternal(repoId, path),
        );
    }

    // A null path shows the folder of the notebook.
    async reveal(repoId: string, path: string | null): Promise<void> {
        await this.actions.attempt("Could not show the folder.", repoId, () =>
            this.services.api.revealEntry(repoId, path),
        );
    }

    // The program reads the file from the disk, so the open notes are saved first.
    async openWith(repoId: string, entry: TreeEntry): Promise<void> {
        // A page can go to a browser from the window that asks for the program.
        const warned =
            entry.kind !== "Artifact" ||
            (await this.warned(
                "Open with...",
                "Choose a program",
                "In another program, this page can use the internet.",
            ));
        if (!warned) return;
        if (!(await this.actions.saved(repoId))) return;
        await this.actions.attempt(`Could not open ${entry.name}.`, repoId, async () => {
            const outcome = await this.services.api.openWith(repoId, entry.path);
            if (outcome.kind === "ProgramRefused") {
                this.services.overlays.toast.show("Folium does not open programs or shortcuts.");
            }
        });
    }

    // True when the person knows that a page outside Folium can use the internet. They are
    // asked once, whichever way the page leaves first.
    private async warned(title: string, action: string, body: string): Promise<boolean> {
        const store = await AppStore.load();
        if (await store.get<boolean>(OutsideActions.BROWSER_WARNED)) return true;
        const yes = await this.services.overlays.confirm.ask({
            title,
            body,
            action,
        });
        if (!yes) return false;
        await store.set(OutsideActions.BROWSER_WARNED, true);
        await store.save();
        return true;
    }
}
