/** Whether a change in the repo means that an open page has to load again. */
export class PageChange {
    static affects(page: string, changed: string[]): boolean {
        const folder = page.slice(0, page.lastIndexOf("/") + 1);
        return changed.some(
            (path) => path === page || (path.startsWith(folder) && /\.(m?js|css)$/i.test(path)),
        );
    }
}
