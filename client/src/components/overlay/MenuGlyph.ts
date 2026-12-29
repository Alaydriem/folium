import type { IconName } from "../look/parts/IconName";
import type { GlyphName } from "../look/parts/GlyphName";

// The icon of the look for an icon that a menu names.
export class MenuGlyph {
    private static readonly all: Record<IconName, GlyphName> = {
        note: "note",
        artifact: "artifact",
        image: "image",
        folder: "folder",
        "folder-open": "folder",
        files: "files",
        select: "task",
        graph: "graph",
        library: "artifact",
        search: "search",
        plus: "plus",
        close: "close",
        more: "more",
        down: "down",
        right: "right",
        back: "back",
        forward: "forward",
        sidebar: "sidebar",
        panel: "sidebar",
        link: "link",
        sync: "sync",
        check: "check",
        alert: "alert",
        expand: "expand",
        reload: "sync",
        inbox: "inbox",
        repo: "repo",
        settings: "settings",
        lock: "lock",
        pencil: "pencil",
        eye: "eye",
        "eye-off": "hidden",
        trash: "trash",
        copy: "copy",
        cut: "cut",
        paste: "paste",
        tab: "window",
        window: "window",
        clock: "clock",
        pin: "pin",
        plant: "plant",
        water: "water",
        sun: "sun",
        tool: "tool",
        book: "book",
        star: "star",
        people: "people",
        place: "place",
        language: "language",
        palette: "palette",
        calendar: "calendar",
    };

    static of(icon: IconName): GlyphName {
        return MenuGlyph.all[icon];
    }
}
