// What the platform gives, never how large anything is: layout follows the container.
export interface PlatformTraits {
    // macOS draws its own window controls and uses Cmd for Ctrl.
    mac: boolean;
    // A phone or tablet has no window to close and no folder to show.
    mobile: boolean;
    // Windows and macOS let the person choose the program for a file.
    openWith: boolean;
    // Windows has a page for its default programs, and takes no note of letter case in a path.
    windows: boolean;
}
