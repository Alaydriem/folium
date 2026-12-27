import type { ShortcutActions } from "../../components/shell/ShortcutActions";

/** The keys of the window. Cmd takes the place of Ctrl on macOS. */
export class Shortcuts {
    constructor(
        private readonly mac: boolean,
        private readonly actions: ShortcutActions,
    ) {}

    attach(target: Window): () => void {
        const listener = (event: KeyboardEvent) => this.handle(event);
        target.addEventListener("keydown", listener);
        return () => target.removeEventListener("keydown", listener);
    }

    handle(event: KeyboardEvent): void {
        if (event.defaultPrevented) return;
        const action = this.actionFor(event);
        if (!action) return;
        event.preventDefault();
        action.call(this.actions);
    }

    private actionFor(event: KeyboardEvent): (() => void) | null {
        const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
        const command = this.mac ? event.metaKey : event.ctrlKey;
        if (event.ctrlKey && key === "Tab") {
            return event.shiftKey ? this.actions.previous : this.actions.next;
        }
        if (event.altKey && !command && !event.shiftKey) {
            if (key === "ArrowLeft") return this.actions.back;
            if (key === "ArrowRight") return this.actions.forward;
        }
        if (!command || event.altKey) return null;
        if (event.shiftKey) {
            if (key === "t") return this.actions.reopen;
            return key === "f" ? this.actions.search : null;
        }
        if (key === "p") return this.actions.search;
        if (key === "t") return this.actions.blank;
        return key === "w" ? this.actions.close : null;
    }
}
