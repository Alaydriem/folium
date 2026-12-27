import { getContext, setContext } from "svelte";
import type { ShellServices } from "./ShellServices";

/** Hands the window's managers to the components under it. Call during component setup. */
export class ShellContext {
    private static readonly KEY = Symbol("shell");

    static provide(services: ShellServices): ShellServices {
        return setContext(ShellContext.KEY, services);
    }

    static use(): ShellServices {
        const services = getContext<ShellServices | undefined>(ShellContext.KEY);
        if (!services) throw new Error("no ShellServices above this component");
        return services;
    }
}
