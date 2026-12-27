// What the platform gives, never how large anything is: layout follows the container.
export interface PlatformTraits {
    // macOS draws its own window controls and uses Cmd for Ctrl.
    mac: boolean;
    // A phone or tablet has no window to close and no folder to show.
    mobile: boolean;
}
