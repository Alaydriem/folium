import { describe, expect, it } from "vitest";
import { PageFaults } from "../../../js/app/reports/PageFaults";
import type { PageFault } from "../../../js/bindings/PageFault";

const ROOT = "http://tauri.localhost/";
const FILE = `${ROOT}_app/immutable/chunks/B4xq_9-a.js`;

// A stack as Chromium writes it: the name and the words first, then a line for each call.
const chromium = (name: string, message: string, ...lines: string[]) =>
    [`${name}: ${message}`, ...lines.map((line) => `    at ${line}`)].join("\n");

const fault = (name: string, message: string, stack: string) =>
    Object.assign(new Error(message), { name, stack });

// A page where errors that nothing caught are sent, and what was handed over from it.
class Page {
    readonly handed: PageFault[] = [];
    readonly window = new EventTarget();

    constructor(
        take: (fault: PageFault) => Promise<void> = async (one) => void this.handed.push(one),
        root = ROOT,
    ) {
        new PageFaults({ reportPageFault: take }, root).listen(this.window);
    }

    error(error: unknown): void {
        this.window.dispatchEvent(Object.assign(new Event("error"), { error }));
    }

    rejection(reason: unknown): void {
        this.window.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason }));
    }
}

describe("page faults", () => {
    it("hands_over_the_place_and_no_words", () => {
        const page = new Page();
        const words = `no note "Roses"\n    at Robin (${FILE}:9:9)`;

        page.error(
            fault(
                "TypeError",
                words,
                chromium(
                    "TypeError",
                    words,
                    `Ee (${FILE}:2:1840)`,
                    `async ${FILE}:1:77`,
                    "Array.map (<anonymous>)",
                ),
            ),
        );

        expect(page.handed).toEqual([
            {
                kind: "TypeError",
                frames: [
                    { file: FILE, line: 2, column: 1840, function: "Ee" },
                    { file: FILE, line: 1, column: 77, function: null },
                ],
            },
        ]);
        expect(JSON.stringify(page.handed)).not.toMatch(/Roses|Robin/);
    });

    it("reads a stack as WebKit writes it, and drops a line of no known form", () => {
        const root = "tauri://localhost/";
        const file = `${root}_app/immutable/nodes/2.c0de.js`;
        const page = new Page(undefined, root);

        page.error(
            fault(
                "RangeError",
                "the roses of Robin",
                [`save@${file}:3:12`, "[native code]", `@${file}:1:5`, `${file}:1:6`].join("\n"),
            ),
        );

        expect(page.handed[0].frames).toEqual([
            { file, line: 3, column: 12, function: "save" },
            { file, line: 1, column: 5, function: null },
        ]);
    });

    it("a_promise_that_failed_is_reported", () => {
        const page = new Page();

        page.rejection(fault("AbortError", "stop", chromium("AbortError", "stop", `${FILE}:4:2`)));

        expect(page.handed).toEqual([
            { kind: "AbortError", frames: [{ file: FILE, line: 4, column: 2, function: null }] },
        ]);
    });

    it("the_same_fault_is_handed_over_once", () => {
        const page = new Page();
        const again = fault("TypeError", "x", chromium("TypeError", "x", `${FILE}:2:10`));

        for (let turn = 0; turn < 3; turn++) page.error(again);
        page.rejection(again);

        expect(page.handed).toHaveLength(1);
    });

    it("hands over a few faults at most for each start of the page", () => {
        const page = new Page();

        for (let column = 1; column <= 20; column++) {
            page.error(fault("Error", "x", chromium("Error", "x", `${FILE}:1:${column}`)));
        }

        expect(page.handed).toHaveLength(10);
    });

    it("never_throws_itself", async () => {
        const stack = chromium("Error", "x", `${FILE}:1:1`);
        const refused = new Page(() => Promise.reject(new Error("no answer")));
        const broken = new Page(() => {
            throw new Error("no bridge");
        });
        const page = new Page();
        const hostile = Object.defineProperty(new Error("x"), "stack", {
            get: () => {
                throw new Error("no stack");
            },
        });
        const thrown: unknown[] = [];
        const keep = (event: Event) => thrown.push(event);
        window.addEventListener("error", keep);

        refused.error(fault("Error", "x", stack));
        broken.error(fault("Error", "x", stack));
        for (const odd of [hostile, null, undefined, "a text", 7, {}]) page.error(odd);
        await new Promise((done) => setTimeout(done, 0));

        window.removeEventListener("error", keep);
        expect(thrown).toEqual([]);
        expect(page.handed).toEqual([]);
    });

    it("ignores_an_error_from_an_artifact", () => {
        const page = new Page();

        page.error(
            fault(
                "Error",
                "x",
                chromium("Error", "x", "draw (http://artifact.localhost/garden/plan.html:3:9)"),
            ),
        );
        // What a browser gives for a script of another origin: no error and no place.
        page.error(null);

        expect(page.handed).toEqual([]);
    });
});
