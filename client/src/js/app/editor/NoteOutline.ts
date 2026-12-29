import { NoteDetails } from "./NoteDetails";
import type { NoteHeadingLine } from "./NoteHeadingLine";
import type { NoteMark } from "./NoteMark";

/** How long a note is and what is where in it. It reads the text one time. */
export class NoteOutline {
    static readonly MOST = 40;
    // A short note still has enough marks to show a place in it.
    private static readonly LEAST = 10;
    private static readonly LINES_EACH = 4;

    readonly headings: NoteHeadingLine[];
    readonly marks: NoteMark[];
    readonly #lines: number;

    constructor(text: string, title: string) {
        this.headings = NoteDetails.headings(text, title);
        this.#lines = text.split("\n").length;
        this.marks = this.#spread();
    }

    // The line that a heading of `before` has in `now`: by its name, and by which of that name
    // it is.
    static lineNow(
        wanted: NoteHeadingLine,
        before: NoteHeadingLine[],
        now: NoteHeadingLine[],
    ): number {
        const named = (from: NoteHeadingLine[]) => from.filter(({ name }) => name === wanted.name);
        const which = named(before).findIndex(({ line }) => line === wanted.line);
        const found = named(now);
        return (found[which] ?? found.at(-1) ?? wanted).line;
    }

    // Whether the whole note is on the screen.
    static fits(view: number, full: number): boolean {
        return full <= view;
    }

    // The part that is read, from 0 to 1.
    static part(scrolled: number, view: number, full: number): number {
        if (NoteOutline.fits(view, full)) return 1;
        return Math.min(1, Math.max(0, scrolled / (full - view)));
    }

    // The line whose heading is the present one: the top line, and at the end of a note that
    // scrolls the last line in sight.
    static reading(
        [first, last]: [number, number],
        scrolled: number,
        view: number,
        full: number,
    ): number {
        // A zoomed window can stop a part of a pixel before the end.
        const ended = !NoteOutline.fits(view, full) && scrolled >= full - view - 1;
        return ended ? last : first;
    }

    // Where in `headings` the one is that the top line is under, or -1 above the first.
    present(first: number): number {
        let found = -1;
        while (this.headings[found + 1]?.line <= first) found += 1;
        return found;
    }

    // For each mark, whether its part is on the screen.
    shown(first: number, last: number): boolean[] {
        return this.marks.map(({ line }, at) => {
            const next = this.marks[at + 1]?.line ?? this.#lines + 1;
            return line <= last && Math.max(line, next - 1) >= first;
        });
    }

    #spread(): NoteMark[] {
        const lines = this.#lines;
        const count = Math.min(
            NoteOutline.MOST,
            Math.max(
                NoteOutline.LEAST,
                this.headings.length,
                Math.ceil(lines / NoteOutline.LINES_EACH),
            ),
        );
        const marks = Array.from({ length: count }, (_, at) => ({
            line: Math.floor((at * lines) / count) + 1,
            level: 0,
        }));
        const kept = this.#kept(count);
        // Each heading takes the place of its line, or the next free one, in their order.
        const places: number[] = [];
        for (const [at, { line }] of kept.entries()) {
            const wanted = Math.floor(((line - 1) * count) / lines);
            places.push(Math.max(wanted, at ? places[at - 1] + 1 : 0));
        }
        for (const [at, { line, level }] of kept.entries()) {
            // Room stays for the headings that follow.
            marks[Math.min(places[at], count - kept.length + at)] = { line, level };
        }
        return marks;
    }

    // The headings of level 1 and 2 first. Where not all have room, they are taken evenly.
    #kept(room: number): NoteHeadingLine[] {
        const take = (from: NoteHeadingLine[], most: number) =>
            from.length <= most
                ? from
                : Array.from({ length: most }, (_, at) => {
                      return from[Math.floor((at * from.length) / most)];
                  });
        const main = take(
            this.headings.filter(({ level }) => level <= 2),
            room,
        );
        const rest = take(
            this.headings.filter(({ level }) => level > 2),
            room - main.length,
        );
        return [...main, ...rest].sort((a, b) => a.line - b.line);
    }
}
