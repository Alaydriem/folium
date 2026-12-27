import type { FlushScope } from "./FlushScope";

interface Registration {
    scope: () => FlushScope;
    flush: () => Promise<void>;
    follow?: (renamed: Promise<string | null>) => Promise<unknown>;
}

/** The screens that hold unsaved work. Each call waits for all of them and fails if one fails. */
export class FlushRegistry {
    private readonly registered = new Set<Registration>();

    // `follow` holds the saves until a rename ends. It gets the new path, or `null` when the
    // rename failed.
    register(
        scope: () => FlushScope,
        flush: () => Promise<void>,
        follow?: (renamed: Promise<string | null>) => Promise<unknown>,
    ): () => void {
        const registration = { scope, flush, follow };
        this.registered.add(registration);
        return () => void this.registered.delete(registration);
    }

    flushTab(tabId: string): Promise<void> {
        return this.run((scope) => scope.tabId === tabId);
    }

    flushRepo(repoId: string): Promise<void> {
        return this.run((scope) => scope.repoId === repoId);
    }

    // The entry itself and, for a folder, all that is inside it.
    flushPath(repoId: string, path: string): Promise<void> {
        return this.run(
            (scope) =>
                scope.repoId === repoId &&
                (scope.path === path || (scope.path?.startsWith(`${path}/`) ?? false)),
        );
    }

    // Saves the repo and renames. What is typed at or inside `from` in the meantime waits, and is
    // saved under the new path before this ends.
    async rename(
        repoId: string,
        from: string,
        to: string,
        action: () => Promise<unknown>,
    ): Promise<void> {
        const saved = this.flushRepo(repoId);
        let end!: (done: boolean) => void;
        const ended = new Promise<boolean>((resolve) => (end = resolve));
        const following: Promise<unknown>[] = [];
        for (const { scope, follow } of this.registered) {
            const { repoId: repo, path } = scope();
            if (!follow || repo !== repoId || !path) continue;
            if (path !== from && !path.startsWith(`${from}/`)) continue;
            const next = to + path.slice(from.length);
            following.push(follow(ended.then((done) => (done ? next : null))));
        }
        try {
            await saved;
            await action();
            end(true);
        } finally {
            // After `true` this does nothing.
            end(false);
            await Promise.allSettled(following);
        }
    }

    flushAll(): Promise<void> {
        return this.run(() => true);
    }

    private async run(wanted: (scope: FlushScope) => boolean): Promise<void> {
        const results = await Promise.allSettled(
            Array.from(this.registered)
                .filter((registration) => wanted(registration.scope()))
                .map((registration) => registration.flush()),
        );
        const failed = results.find((result) => result.status === "rejected");
        if (failed) throw failed.reason;
    }
}
