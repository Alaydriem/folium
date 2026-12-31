import type { Link, NoteLinks } from "../../bindings";
import type { NoteTarget } from "./NoteTarget";

/** What a note links to: its media, and its notes and other files. */
export class NoteTargets {
    private static readonly NOTE = /\.(md|markdown)$/i;
    private static readonly KINDS: [NoteTarget["kind"], RegExp][] = [
        ["note", NoteTargets.NOTE],
        ["artifact", /\.html?$/i],
        ["image", /\.(png|jpe?g|gif|webp|svg|bmp|avif)$/i],
        ["video", /\.(mp4|m4v|mov|webm|mkv|ogv)$/i],
        ["sound", /\.(mp3|m4a|aac|wav|ogg|opus|flac)$/i],
        ["pdf", /\.pdf$/i],
    ];
    private static readonly MEDIA: NoteTarget["kind"][] = ["image", "video", "sound"];

    static of(links: NoteLinks, path: string): { media: NoteTarget[]; files: NoteTarget[] } {
        const found = new Map<string, NoteTarget>();
        for (const link of [...links.outgoing].sort((a, b) => a.start - b.start)) {
            if (link.to_path === path) continue;
            const target = NoteTargets.#target(link);
            if (target.name && !found.has(target.key)) found.set(target.key, target);
        }
        const all = [...found.values()];
        const media = (target: NoteTarget) => NoteTargets.MEDIA.includes(target.kind);
        return { media: all.filter(media), files: all.filter((target) => !media(target)) };
    }

    static #target({ raw, to_path, place: elsewhere }: Link): NoteTarget {
        // A note of a notebook, for a file that is in none.
        const path = to_path ?? elsewhere?.path ?? null;
        const place = path ?? NoteTargets.#written(raw);
        const known = NoteTargets.KINDS.find(([, ending]) => ending.test(place))?.[0];
        // A `[[name]]` with no match asks for a note.
        const asks = path === null && /^!?\[\[/.test(raw);
        const short = place.replace(NoteTargets.NOTE, "");
        return {
            key:
                path === null
                    ? `missing:${short.toLowerCase()}`
                    : `path:${elsewhere?.repo_id ?? ""}:${path}`,
            name: short.slice(short.lastIndexOf("/") + 1).trim(),
            path,
            kind: known ?? (asks ? "note" : "other"),
            raw,
        };
    }

    // The place that a link names, without its heading and its label.
    static #written(raw: string): string {
        const wiki = /^!?\[\[([^\]|#]*)/.exec(raw);
        if (wiki) return wiki[1].trim();
        const address = /\]\(\s*(?:<([^>]*)>|([^\s)]*))/.exec(raw);
        const place = (address?.[1] ?? address?.[2] ?? raw).split("#")[0];
        try {
            return decodeURIComponent(place);
        } catch {
            return place;
        }
    }
}
