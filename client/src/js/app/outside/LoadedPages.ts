/** The pages of one file that the person loaded with a click. */
export interface LoadedPages {
    has(path: string): boolean;
    add(path: string): void;
}
