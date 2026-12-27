// What a registered screen shows, so that a caller can save only what an action touches.
export interface FlushScope {
    tabId: string;
    repoId: string;
    path?: string;
}
