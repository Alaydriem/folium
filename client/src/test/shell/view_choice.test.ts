import { get, writable, type Writable } from "svelte/store";
import { beforeEach, describe, expect, it } from "vitest";
import { ViewChoice } from "../../js/app/ViewChoice";
import type { Repo } from "../../js/bindings";

describe("the choice of one view", () => {
    const names = ["Garden", "Workshop", "Kitchen", "Cellar", "Attic"];
    const more = ["Pond", "Shed", "Porch", "Orchard"];
    const repo = (name: string) => ({ id: name, name }) as Repo;
    const ids = (choice: ViewChoice) => get(choice.chosen).map((entry) => entry.id);

    let shown: Writable<Repo[]>;
    let choice: ViewChoice;

    // Unticks every shown notebook that is not wanted.
    const pick = (...wanted: string[]) =>
        get(shown)
            .filter((entry) => !wanted.includes(entry.id))
            .forEach((entry) => choice.toggle(entry.id));

    beforeEach(() => {
        shown = writable([...names, ...more].map(repo));
        choice = new ViewChoice(shown);
    });

    it("takes all shown notebooks without a choice", () => {
        expect(get(choice.label)).toBe("All shown");
        expect(get(choice.all)).toBe(true);
        expect(ids(choice)).toEqual([...names, ...more]);
    });

    it("names one or two chosen notebooks", () => {
        pick("Garden", "Workshop");

        expect(get(choice.label)).toBe("Garden, Workshop");
        expect(get(choice.all)).toBe(false);
        expect(ids(choice)).toEqual(["Garden", "Workshop"]);

        choice.toggle("Workshop");

        expect(get(choice.label)).toBe("Garden");
    });

    it("counts more than two", () => {
        pick("Garden", "Workshop", "Kitchen", "Cellar");

        expect(get(choice.label)).toBe("4 of 9 notebooks");
    });

    it("goes back to all when the last one is unticked", () => {
        pick("Garden");
        choice.toggle("Garden");

        expect(get(choice.label)).toBe("All shown");
        expect(get(choice.all)).toBe(true);
    });

    it("goes back to all when every one is ticked again, and on reset", () => {
        choice.toggle("Pond");
        choice.toggle("Pond");

        expect(get(choice.all)).toBe(true);

        choice.toggle("Pond");
        choice.reset();

        expect(get(choice.all)).toBe(true);
    });

    it("lets a hidden notebook leave the choice", () => {
        pick("Garden", "Workshop");
        const stop = choice.chosen.subscribe(() => {});
        shown.update((all) => all.filter((entry) => entry.id !== "Workshop"));
        shown.update((all) => [...all, repo("Workshop")]);

        expect(ids(choice)).toEqual(["Garden"]);
        stop();
    });

    it("goes back to all when every chosen notebook is hidden", () => {
        pick("Garden");
        shown.update((all) => all.filter((entry) => entry.id !== "Garden"));

        expect(get(choice.all)).toBe(true);
        expect(get(choice.label)).toBe("All shown");
    });

    it("does not add a notebook that is shown later to a choice", () => {
        pick("Garden", "Workshop");
        shown.update((all) => [...all, repo("Loft")]);

        expect(ids(choice)).toEqual(["Garden", "Workshop"]);
    });
});
