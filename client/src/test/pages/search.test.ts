import { fireEvent, render, screen } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import SearchScreen from "../../components/screens/SearchScreen.svelte";
import { World } from "../shell/world";
import Harness from "./Harness.svelte";

describe("search panel", () => {
    beforeEach(() => World.clear());

    it("lists names first, then hits in text, and opens a hit", async () => {
        const world = new World();
        const hit = (title: string, name_match: boolean, excerpt: string) => ({
            repo_id: "sample",
            path: `Tools/${title}.md`,
            title,
            kind: "Note" as const,
            name_match,
            matches: name_match ? 0 : 3,
            excerpt,
            at: name_match ? null : 0,
            ranges: [] as [number, number][],
        });
        vi.spyOn(world.api, "search").mockResolvedValue({
            hits: [hit("Water plan", false, "Let the rain barrel work."), hit("Rain", true, "")],
            matches: 1,
            notes: 1,
        });
        const opened = vi.spyOn(world.services.tabs, "open").mockResolvedValue(undefined as never);
        const onclose = vi.fn();
        render(Harness, {
            props: {
                services: world.services,
                screen: SearchScreen,
                props: { repoId: "sample", onclose },
            },
        });

        const field = screen.getByPlaceholderText("Search notes and artifacts");
        await fireEvent.input(field, { target: { value: "rain" } });
        const results = screen.getByRole("listbox", { name: "Results" });
        await vi.waitFor(() => expect(results).toHaveTextContent("In text"));
        const text = results.textContent!;
        expect(text.indexOf("Names")).toBeLessThan(text.indexOf("In text"));
        const options = screen.getAllByRole("option");
        expect(options.map((option) => option.textContent)).toEqual([
            expect.stringContaining("Rain"),
            expect.stringContaining("Water plan"),
        ]);
        expect(options[1].querySelector(".count")).toHaveTextContent("3");
        expect(options[0].querySelector(".count")).toBeNull();
        await fireEvent.click(options[1]);
        expect(onclose).toHaveBeenCalled();
        expect(opened).toHaveBeenCalledWith(
            { kind: "note", repoId: "sample", path: "Tools/Water plan.md" },
            { newTab: false },
        );
    });
});
