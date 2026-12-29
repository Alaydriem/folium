import { describe, expect, it } from "vitest";
import type { Link } from "../../js/bindings";
import { NoteRoom } from "../../components/look/frames/NoteRoom";
import { NoteCover } from "../../js/app/editor/NoteCover";
import { NoteDetails } from "../../js/app/editor/NoteDetails";
import { NoteRelations } from "../../js/app/editor/NoteRelations";
import { FakeApi } from "../fake_api";
import { OpenNote } from "./open";

function link(from: string, to: string | null, raw: string, sentence: string): Link {
    return { from_path: from, to_path: to, raw, start: 0, end: 0, sentence, choices: [] };
}

describe("the details of a note", () => {
    it("names the year of a change only when it is not this year", () => {
        const now = new Date(2026, 11, 26);
        expect(NoteDetails.day(new Date(2026, 5, 14).getTime(), now)).toBe("14 June");
        expect(NoteDetails.day(new Date(2025, 5, 14).getTime(), now)).toBe("14 June 2025");
    });

    it("lists the headings, without code and without the title said again", () => {
        const text = "# Peas\n\n## This **week**\n```\n# not one\n```\n### [[Beds/North]] ###\n";
        expect(NoteDetails.headings(text, "Peas")).toEqual([
            { name: "This **week**", label: "This week", level: 2, line: 3 },
            { name: "[[Beds/North]]", label: "North", level: 3, line: 7 },
        ]);
    });
});

describe("the relations of a note", () => {
    const links = {
        incoming: [
            link(
                "Tomato.md",
                "Water.md",
                "[[Water]]",
                "- [ ] Follow the [[Water]] with [[Hose|it]].",
            ),
            link("Tomato.md", "Water.md", "[[Water]]", "Again [[Water]]."),
        ],
        outgoing: [
            link("Water.md", "Tomato.md", "[[Tomato]]", ""),
            link("Water.md", "Barrel.md", "[[Barrel]]", ""),
            link("Water.md", "Chart.html", "[[Chart.html]]", ""),
            link("Water.md", null, "[[Gone]]", ""),
            link("Water.md", "Water.md", "[[Water]]", ""),
        ],
    };

    it("gives one sentence for each note that links here, as a reader sees it", () => {
        expect(NoteRelations.backlinks(links, "Water.md")).toEqual([
            {
                path: "Tomato.md",
                title: "Tomato",
                before: "Follow the ",
                link: "Water",
                after: " with it.",
            },
        ]);
    });

    it("counts each linked note one time", () => {
        expect(NoteRelations.linkedNotes(links, "Water.md")).toBe(2);
    });
});

describe("the room for the relations", () => {
    it("keeps the panel away when the note would get less than 560 px", () => {
        expect(NoteRoom.fits(1032)).toBe(true);
        expect(NoteRoom.fits(1031)).toBe(false);
    });
});

describe("the cover", () => {
    it("is no cover when the file is gone or cannot be shown", async () => {
        const api = new FakeApi();
        const files = new Set(["Pictures/peas.png"]);
        expect(await NoteCover.address(api, "sample", null, files)).toBeNull();
        expect(await NoteCover.address(api, "sample", "Pictures/gone.png", files)).toBeNull();
        api.fileUrl = () => Promise.reject(new Error("no such file"));
        expect(await NoteCover.address(api, "sample", "Pictures/peas.png", files)).toBeNull();
        api.fileUrl = async () => "folium://peas";
        expect(await NoteCover.address(api, "sample", "Pictures/peas.png", files)).toBe(
            "folium://peas",
        );
    });
});

describe("the look of the text", () => {
    function lines(note: OpenNote): string[] {
        return [...note.editor.view.contentDOM.querySelectorAll(".cm-line")].map(
            (line) => `${line.className} | ${line.textContent}`,
        );
    }

    it("shows the head of a callout without its mark", async () => {
        const text = "x\n\n> [!note] After a warm night\n> Push a finger in.";
        const note = await OpenNote.with(text);
        expect(lines(note)[2]).toContain("cm-callout-head");
        expect(lines(note)[2]).toContain("| After a warm night");
        expect(note.text()).toBe(text);
    });

    it("marks a done task, and the first and last row of a table in a quote", async () => {
        const note = await OpenNote.with("x\n\n- [x] filter\n\n> | A |\n> |---|\n> | 1 |\n> | 2 |");
        const classes = lines(note);
        expect(classes[2]).toContain("cm-task-done");
        expect(classes[4]).toContain("cm-table-first");
        expect(classes[6]).toContain("cm-table-odd");
        expect(classes[7]).toContain("cm-table-last");
        expect(classes[7]).not.toContain("cm-table-odd");
    });

    it("strikes only the words of a done task", async () => {
        const note = await OpenNote.with("x\n\n- [x] Move the hose  \n- [ ] Mulch");
        const struck = note.editor.view.contentDOM.querySelectorAll(".cm-task-words");
        expect([...struck].map((mark) => mark.textContent)).toEqual(["Move the hose"]);
    });

    it("keeps a short gap between a heading and its tasks", async () => {
        const note = await OpenNote.with("x\n\n## Week\n\n- [ ] Mulch\n\nplain");
        const classes = lines(note);
        expect(classes[3]).toContain("cm-blank-tasks");
        expect(classes[1]).not.toContain("cm-blank-tasks");
        expect(classes[5]).not.toContain("cm-blank-tasks");
    });
});
