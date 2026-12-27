import { Prec } from "@codemirror/state";
import { keymap, type KeyBinding } from "@codemirror/view";
import { InlineFormat } from "./InlineFormat";
import type { InlineKind } from "./InlineKind";

/** The keys that format text. They work with the marks hidden and in sight. */
export class FormatKeys {
    static readonly extension = Prec.highest(
        keymap.of([
            FormatKeys.#inline("Mod-b", "bold"),
            FormatKeys.#inline("Mod-i", "italic"),
            FormatKeys.#inline("Mod-Shift-x", "strike"),
            FormatKeys.#inline("Mod-e", "code"),
        ]),
    );

    // The key is taken also where it changes nothing, or the web view would format by itself.
    static #inline(key: string, kind: InlineKind): KeyBinding {
        return {
            key,
            run: (view) => {
                InlineFormat.toggle(view, kind);
                return true;
            },
        };
    }
}
