import { getContext, setContext } from "svelte";
import type { PhoneShell } from "./PhoneShell";

/** Hands the phone layout to the parts under the window that change with it. */
export class PhoneContext {
    private static readonly KEY = Symbol("phone");

    static provide(phone: PhoneShell): PhoneShell {
        return setContext(PhoneContext.KEY, phone);
    }

    // None for a part that stands alone.
    static find(): PhoneShell | undefined {
        return getContext<PhoneShell | undefined>(PhoneContext.KEY);
    }
}
