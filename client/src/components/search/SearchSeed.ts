// What search starts with when it is opened for something.
export interface SearchSeed {
    query: string;
    // Only what is inside this folder. Empty for no limit.
    folder: string;
    // The notebook of the folder, else empty.
    repoId: string;
}
