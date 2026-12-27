import { AppStore } from "../../js/app/services/AppStore";

/** How wide the sidebar may be, and the width that the person chose. */
export class SideWidth {
    static readonly USUAL = 252;
    static readonly LEAST = 200;
    static readonly MOST = 640;
    static readonly STEP = 16;

    private static readonly KEY = "sidebar_width";

    // The page keeps at least half of the window.
    static fit(wanted: number, room: number): number {
        const most = room > 0 ? Math.min(SideWidth.MOST, room / 2) : SideWidth.MOST;
        return Math.round(Math.max(SideWidth.LEAST, Math.min(most, wanted)));
    }

    static async kept(): Promise<number> {
        const store = await AppStore.load();
        return (await store.get<number>(SideWidth.KEY)) ?? SideWidth.USUAL;
    }

    static async keep(width: number): Promise<void> {
        const store = await AppStore.load();
        await store.set(SideWidth.KEY, width);
        await store.save();
    }
}
