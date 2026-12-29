import type { Attachment } from "svelte/attachments";
import { MenuBuilder } from "../../js/app/MenuBuilder";
import { MenuTarget } from "../../js/app/overlay/MenuTarget";
import type { TreeEntry } from "../../js/bindings/TreeEntry";
import { EntryLook } from "../look/parts/EntryLook";
import type { ShellServices } from "../shell/ShellServices";
import { TabLook } from "../shell/TabLook";
import { PhoneMenus } from "./PhoneMenus";

/** Opens the menu of a row of a phone, for a long press, a right click and the menu key. */
export class PhoneRowMenus {
    // One attachment for each path: a new one would close the open menu on every refresh.
    private readonly targets = new Map<string, Attachment<HTMLElement>>();

    constructor(
        private readonly services: ShellServices,
        private readonly repoId: () => string,
        // The entry of a path as it is now.
        private readonly entry: (path: string) => TreeEntry | undefined,
    ) {}

    of(entry: TreeEntry): Attachment<HTMLElement> {
        const { path, name, kind } = entry;
        const kept = this.targets.get(path);
        if (kept) return kept;
        const attach = MenuTarget.attach({
            title: EntryLook.label(name),
            detail: TabLook.folders(path),
            kind: EntryLook.icon(kind),
            entries: () => {
                const now = this.entry(path);
                if (!now) return [];
                const lines = new PhoneMenus(this.services).entry(this.repoId(), now);
                return MenuBuilder.inFiles(lines);
            },
            overlays: this.services.overlays,
        });
        this.targets.set(path, attach);
        return attach;
    }

    // The keys of the file list, such as F2 and Delete.
    key(event: KeyboardEvent, entry: TreeEntry): void {
        new MenuBuilder(this.services).key(event, this.repoId(), entry);
    }
}
