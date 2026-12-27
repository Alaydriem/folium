export interface MenuHooks {
    close(): void;
    // Leaves the deepest submenu. False when no submenu is open.
    back(): boolean;
}
