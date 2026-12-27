import { describe, expect, it } from "vitest";
import type { Link } from "../../js/bindings";
import { NoteTargets } from "../../js/app/editor/NoteTargets";

const HERE = "Garden/Beds.md";

// The links stand in the text in the order of the list, unless `start` says otherwise.
function targets(...found: [raw: string, to: string | null, start?: number][]) {
    const outgoing: Link[] = found.map(([raw, to_path, start], at) => ({
        from_path: HERE,
        to_path,
        raw,
        start: start ?? at * 100,
        end: 0,
        sentence: "",
        choices: [],
    }));
    return NoteTargets.of({ outgoing, incoming: [] }, HERE);
}

describe("the notes and files that a note links to", () => {
    it("come in the order of the text", () => {
        const { files } = targets(
            ["[[Sage]]", "Plants/Sage.md", 90],
            ["[[Mint]]", "Plants/Mint.md", 10],
        );
        expect(files.map((file) => file.name)).toEqual(["Mint", "Sage"]);
    });

    it("show one time each, however the link is written", () => {
        const { files } = targets(
            ["[[Thyme]]", "Plants/Thyme.md"],
            ["[t](Plants/Thyme.md)", "Plants/Thyme.md"],
            ["[[Thyme#Water|its water]]", "Plants/Thyme.md"],
        );
        expect(files).toHaveLength(1);
        expect(files[0]).toMatchObject({
            name: "Thyme",
            path: "Plants/Thyme.md",
            kind: "note",
            raw: "[[Thyme]]",
        });
    });

    it("leave out the note itself", () => {
        const { files } = targets(["[[Beds]]", HERE], ["[[#North bed]]", HERE]);
        expect(files).toEqual([]);
    });

    it("keep the ending of a file, and put pictures, video and sound apart", () => {
        const { media, files } = targets(
            ["![[harbour.PNG]]", "Pictures/harbour.PNG"],
            ["![[Garden plan.html]]", "Garden plan.html"],
            ["[film](hose.mp4)", "hose.mp4"],
            ["[[rain.ogg]]", "rain.ogg"],
            ["[[Seeds.pdf]]", "Seeds.pdf"],
            ["[[beds.csv]]", "beds.csv"],
        );
        expect(media.map(({ name, kind }) => [name, kind])).toEqual([
            ["harbour.PNG", "image"],
            ["hose.mp4", "video"],
            ["rain.ogg", "sound"],
        ]);
        expect(files.map(({ name, kind }) => [name, kind])).toEqual([
            ["Garden plan.html", "artifact"],
            ["Seeds.pdf", "pdf"],
            ["beds.csv", "other"],
        ]);
    });
});

describe("a target that is not there", () => {
    it("is media by its ending, and else the note that its name asks for", () => {
        const { media, files } = targets(
            ["![[map.png]]", null],
            ["[[Plants/Gone#Water|it]]", null],
            ["[a list](Old%20list.md)", null],
        );
        expect(media).toMatchObject([{ name: "map.png", path: null, kind: "image" }]);
        expect(files).toMatchObject([
            { name: "Gone", path: null, kind: "note", raw: "[[Plants/Gone#Water|it]]" },
            { name: "Old list", path: null, kind: "note" },
        ]);
    });

    it("is one target when only the case of the name differs", () => {
        const { files } = targets(["[[Gone]]", null], ["[[gone]]", null], ["[g](GONE.md)", null]);
        expect(files.map((file) => file.name)).toEqual(["Gone"]);
    });

    it("shows its name when the address is not a valid one", () => {
        const { files } = targets(["[half](50%.md)", null]);
        expect(files.map((file) => file.name)).toEqual(["50%"]);
    });
});
