import type { Repo } from "../../js/bindings/Repo";

// The notebook that a new note goes to when the person named none.
export class NotebookChoice {
    // The one used last when it is shown or open, else the first shown, else the first open one.
    // One whose folder is gone takes no note.
    static of(repos: Repo[], last: string | null, shown: Repo[], open: string[]): string | null {
        const there = repos.filter((repo) => !repo.missing);
        const seen = new Set(shown.map((repo) => repo.id));
        const used = there.find(
            (repo) => repo.id === last && (seen.has(repo.id) || open.includes(repo.id)),
        );
        const found =
            used ??
            there.find((repo) => seen.has(repo.id)) ??
            there.find((repo) => open.includes(repo.id));
        return found?.id ?? null;
    }
}
