import type { SyncTrouble } from "../../js/bindings/SyncTrouble";
import { UnsentText } from "../look/parts/UnsentText";

/** The words of the bar that says that notebooks do not sync. */
export class TroubleText {
    static of(troubles: { name: string; trouble: SyncTrouble }[]): {
        title: string;
        reason: string;
    } {
        if (troubles.length > 1) {
            return {
                title: `${troubles.length} notebooks are not syncing`,
                reason: troubles.map(({ name }) => name).join(", "),
            };
        }
        const [{ name, trouble }] = troubles;
        return {
            title:
                trouble.unsent === 0
                    ? `${name} is not syncing`
                    : `${name}: ${UnsentText.of(trouble.unsent)}`,
            reason: trouble.reason,
        };
    }
}
