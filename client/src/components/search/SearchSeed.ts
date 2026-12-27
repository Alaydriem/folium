// What search starts with when it is opened for something.
export interface SearchSeed {
    query: string;
    // Only what is inside this folder. Empty for the whole repo.
    folder: string;
}
