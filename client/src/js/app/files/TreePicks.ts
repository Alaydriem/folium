import { derived, get, writable, type Readable, type Writable } from "svelte/store";
import { Selection } from "../../../components/library/Selection";

/** The rows of the file list that are picked. They are all of one notebook. */
export class TreePicks {
    private readonly selection = new Selection();
    private readonly repoStore: Writable<string | null> = writable(null);
    // The notebook is null while nothing is picked.
    public readonly state: Readable<{ repoId: string | null; paths: ReadonlySet<string> }> =
        derived([this.repoStore, this.selection.picked], ([repoId, paths]) => ({
            repoId: paths.size > 0 ? repoId : null,
            paths,
        }));

    // True while a move or a delete of the picked rows runs.
    running = false;

    // A row of picks starts at this path, which is not picked itself.
    start(repoId: string, path: string): void {
        const now = get(this.state).repoId;
        if (now !== null && now !== repoId) return;
        this.use(repoId);
        this.selection.start(path);
    }

    // A row in a picked folder goes with that folder. To take it out leaves the folder out too.
    toggle(repoId: string, path: string): void {
        this.use(repoId);
        const above = [...get(this.state).paths].filter((one) => path.startsWith(`${one}/`));
        if (above.length > 0) this.selection.drop([...above, path]);
        else this.selection.toggle(path);
    }

    // Picks every row from the last one to this one.
    extend(repoId: string, shown: string[], path: string): void {
        this.use(repoId);
        this.selection.extend(shown, path);
    }

    // A row that the list does not show any more is not picked.
    keep(repoId: string, shown: string[]): void {
        if (get(this.state).repoId === repoId) this.selection.keep(shown);
    }

    clear(): void {
        this.selection.clear();
    }

    // Whether the path or a folder above it is picked.
    static has(paths: ReadonlySet<string>, path: string): boolean {
        if (paths.size === 0) return false;
        for (let end = path.length; end > 0; end = path.lastIndexOf("/", end - 1)) {
            if (paths.has(path.slice(0, end))) return true;
        }
        return false;
    }

    private use(repoId: string): void {
        if (get(this.repoStore) === repoId) return;
        this.selection.clear();
        this.repoStore.set(repoId);
    }
}
