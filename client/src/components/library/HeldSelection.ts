// What the library of the picked cards says while an action for them runs.
export interface HeldSelection {
    // Whether the library is still the screen that shows.
    shown(): boolean;
    // The paths that are picked now.
    paths(): string[];
    // What one of them is called. A library picks artifacts, a list of files picks anything.
    word?: "item";
}
