import { Store } from "@tauri-apps/plugin-store";

/**
 * The one handle to `store.json`.
 *
 * Every `Store.load` is a `path/getDataDir` round trip that Tauri runs on Android's UI thread,
 * and that thread is busy while the app starts. The promise is shared, not the store, so
 * callers during start-up wait on one load.
 */
export class AppStore {
    private static readonly PATH = "store.json";

    private static handle: Promise<Store> | null = null;

    static load(): Promise<Store> {
        AppStore.handle ??= Store.load(AppStore.PATH, { autoSave: false, defaults: {} });
        return AppStore.handle;
    }
}
