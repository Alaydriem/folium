import { getContext, setContext, type Snippet } from "svelte";
import { writable, type Writable } from "svelte/store";
import type { LoadedPages } from "../../js/app/outside/LoadedPages";
import type { OutsideTab } from "../../js/app/outside/OutsideTab";
import type { FlushScope } from "./FlushScope";
import type { ShellServices } from "./ShellServices";

/** What one mounted screen can tell the window. Call `use` during component setup. */
export class ScreenContext {
    private static readonly KEY = Symbol("screen");

    // True while the screen holds text that is nowhere else. It then stays in sight, also when
    // its file is gone.
    readonly busy: Writable<boolean> = writable(false);

    // Set for the screen of a file that is in no notebook.
    outside: OutsideTab | null = null;
    // Set with it: the pages that a click loaded in this tab.
    pages: LoadedPages | undefined;

    private readonly undo: (() => void)[] = [];

    constructor(
        private readonly services: ShellServices,
        private readonly scope: () => FlushScope,
    ) {}

    static provide(context: ScreenContext): ScreenContext {
        return setContext(ScreenContext.KEY, context);
    }

    static use(): ScreenContext {
        const context = getContext<ScreenContext | undefined>(ScreenContext.KEY);
        if (!context) throw new Error("no screen above this component");
        return context;
    }

    // The tab of this screen, which in a split need not be the one in use.
    get tabId(): string {
        return this.scope().tabId;
    }

    // `flush` saves what the screen holds. The window waits for it before the screen goes away,
    // and before a rename, a move, a delete or a close. A rejection stops that action.
    onFlush(flush: () => Promise<void>): void {
        this.undo.push(this.services.flushes.register(this.scope, flush));
    }

    // Like `onFlush`, for work that can outlive the screen: the caller takes it away after the
    // last save. `follow` holds the saves while the file gets another name.
    keep(
        path: () => string,
        flush: () => Promise<void>,
        follow: (renamed: Promise<string | null>) => Promise<unknown>,
    ): () => void {
        const { tabId, repoId } = this.scope();
        return this.services.flushes.register(
            () => ({ tabId, repoId, path: path() }),
            flush,
            follow,
        );
    }

    // Shows this at the right end of the tab row while the screen is the active one.
    rowEnd(content: Snippet): void {
        const { tabId } = this.scope();
        this.services.rowEnds.update((all) => ({ ...all, [tabId]: content }));
        this.undo.push(() =>
            this.services.rowEnds.update((all) => {
                const rest = { ...all };
                delete rest[tabId];
                return rest;
            }),
        );
    }

    destroy(): void {
        this.undo.splice(0).forEach((undo) => undo());
    }
}
