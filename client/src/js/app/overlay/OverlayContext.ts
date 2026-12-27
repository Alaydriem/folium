import { getContext, setContext } from "svelte";
import type { Overlays } from "./Overlays";

/** Hands the page's `Overlays` to the components under it. Call during component setup. */
export class OverlayContext {
    static readonly KEY = Symbol("overlays");

    static provide(overlays: Overlays): Overlays {
        return setContext(OverlayContext.KEY, overlays);
    }

    static use(): Overlays {
        const overlays = getContext<Overlays | undefined>(OverlayContext.KEY);
        if (!overlays) throw new Error("no Overlays above this component");
        return overlays;
    }
}
