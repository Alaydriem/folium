import { beforeEach, describe, expect, it, vi } from "vitest";
import { FileActions } from "../../js/app/FileActions";
import { OutsideLink } from "../../js/app/links/OutsideLink";
import type { EntryKind, TreeEntry } from "../../js/bindings";
import { FakeApi } from "../fake_api";
import { World } from "../shell/world";

// The rules that the reader of a link follows: plain slashes part it, each part is decoded
// once, and the text after a plain ? or # is left out.
const read = (link: string) =>
    link
        .slice("folium://notebook/".length)
        .split(/[?#]/)[0]
        .split("/")
        .map((part) => decodeURIComponent(part));

describe("a link for other apps", () => {
    it("names the notebook and the path of a note", () => {
        expect(OutsideLink.of("Garden", "Beds/Tomatoes.md", "Note")).toBe(
            "folium://notebook/Garden/f/Beds/Tomatoes.md",
        );
    });

    it("codes a space in the path of a page", () => {
        expect(OutsideLink.of("Garden", "Plans/Pond map.html", "Artifact")).toBe(
            "folium://notebook/Garden/a/Plans/Pond%20map.html",
        );
    });

    it("codes each sign that would end or break a link", () => {
        const link = OutsideLink.of("Garden", "a#b%c?d(e)f'g!h*i.md", "Note");
        expect(link).toBe("folium://notebook/Garden/f/a%23b%25c%3Fd%28e%29f%27g%21h%2Ai.md");
    });

    it("is read back to the same notebook and path", () => {
        const notebook = "My garden #2 (été)?";
        const path = "Été/50% shade/Crème brûlée's *bed*!.md";
        const [name, form, ...rest] = read(OutsideLink.of(notebook, path, "Note"));
        expect([name, form, rest.join("/")]).toEqual([notebook, "f", path]);
    });

    it("gives f to notes and code files and a to all others", () => {
        const kinds: EntryKind[] = ["Note", "Text", "Artifact", "Image", "Pdf", "Folder"];
        const forms = kinds.map((kind) => read(OutsideLink.of("Garden", "x", kind))[1]);
        expect(forms).toEqual(["f", "f", "a", "a", "a", "a"]);
    });
});

describe("Copy link for other apps", () => {
    const REPO = FakeApi.REPO_ID;
    const entry: TreeEntry = {
        path: "Beds/Tomatoes.md",
        name: "Tomatoes.md",
        kind: "Note",
        modified_ms: 0,
        note_count: 0,
        ignored: false,
    };
    const writeText = vi.fn(async (_: string) => {});
    let world: World;

    beforeEach(async () => {
        await World.clear();
        world = new World();
        writeText.mockClear();
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText },
            configurable: true,
        });
        await world.services.repos.load();
    });

    it("copies the link with the name of the notebook and says so", async () => {
        const [repo] = await world.api.listRepos();
        const toast = vi.spyOn(world.services.overlays.toast, "show");

        await new FileActions(world.services).copyOutsideLink(REPO, entry);

        expect(writeText).toHaveBeenCalledWith(
            OutsideLink.of(repo.name, "Beds/Tomatoes.md", "Note"),
        );
        expect(toast).toHaveBeenCalledWith("Link copied");
    });
});
