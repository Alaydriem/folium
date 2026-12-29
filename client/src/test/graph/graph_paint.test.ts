import { describe, expect, it } from "vitest";
import { GraphCamera } from "../../js/app/graph/GraphCamera";
import { GraphPainter } from "../../js/app/graph/GraphPainter";
import { GraphStyle } from "../../js/app/graph/GraphStyle";
import type { GraphView } from "../../js/app/graph/GraphView";
import type { SceneNode } from "../../js/app/graph/SceneNode";
import { RecordingCanvas } from "./recording_canvas";

const TOKENS = {
    "--color-accent": "accent",
    "--color-halo": "halo",
    "--color-thread": "thread",
    "--color-surface": "ground",
    "--color-ink": "ink",
    "--color-soft": "soft",
    "--color-leaf": "leaf",
    "--opacity-far": "0.6",
    "--type-11": "11px",
    "--type-12": "12px",
    "--font-writer": "writer",
};

// Four notes in a row: Beds - Peas - Soup - Start. The second is open.
function paint(open: string | null = "Peas", clear = false) {
    const element = document.createElement("canvas");
    for (const [name, value] of Object.entries(TOKENS)) element.style.setProperty(name, value);
    document.body.append(element);

    const names = ["Beds", "Peas", "Soup", "Start"];
    const nodes: SceneNode[] = names.map((title) => ({
        path: title,
        title,
        folder: "",
        links: 1,
        color: "--color-leaf",
        radius: 5,
    }));
    const lines = names.slice(1).map((b, at) => ({ a: names[at], b, links: [] }));
    const view = {
        nodes,
        lines,
        positionOf: (path: string) => ({ x: names.indexOf(path) * 200 - 300, y: 0 }),
    } as unknown as GraphView;
    const camera = new GraphCamera();
    camera.width = 800;
    camera.height = 600;

    const canvas = new RecordingCanvas();
    new GraphPainter(canvas.context, new GraphStyle(element)).paint(view, camera, {
        ringed: open,
        lit: open,
        picked: null,
        handle: null,
        drawing: null,
        clear,
    });
    element.remove();
    return canvas;
}

// A large graph: a chain of notes in a grid, so that all are in the picture.
function large(count: number, moving: boolean) {
    const element = document.createElement("canvas");
    for (const [name, value] of Object.entries(TOKENS)) element.style.setProperty(name, value);
    document.body.append(element);
    const nodes: SceneNode[] = Array.from({ length: count }, (_, at) => ({
        path: `${at}`,
        title: `${at}`,
        folder: "",
        links: 2,
        color: "--color-leaf",
        radius: 5,
    }));
    const lines = nodes.slice(1).map((node, at) => ({ a: `${at}`, b: node.path, links: [] }));
    const view = {
        nodes,
        lines,
        positionOf: (path: string) => ({
            x: (Number(path) % 30) * 100 - 1500,
            y: Math.floor(Number(path) / 30) * 40 - 400,
        }),
    } as unknown as GraphView;
    const camera = new GraphCamera();
    camera.width = 3200;
    camera.height = 1200;
    const canvas = new RecordingCanvas();
    new GraphPainter(canvas.context, new GraphStyle(element)).paint(view, camera, {
        ringed: null,
        lit: null,
        picked: null,
        handle: null,
        drawing: null,
        moving,
    });
    element.remove();
    return canvas;
}

// Closed folder circles in a row, as [name, notes, x, radius]. The middle of the picture is
// (400, 300).
function map(folders: [string, number, number, number][], apart = true) {
    const element = document.createElement("canvas");
    for (const [name, value] of Object.entries(TOKENS)) element.style.setProperty(name, value);
    document.body.append(element);
    const nodes: SceneNode[] = folders.map(([title, count, , radius]) => ({
        path: `${title}/`,
        title,
        folder: title,
        links: 0,
        color: "--color-leaf",
        radius,
        island: { count, open: false, deep: false },
    }));
    const view = {
        nodes,
        lines: [],
        positionOf: (path: string) => ({
            x: folders.find(([title]) => `${title}/` === path)![2],
            y: 0,
        }),
    } as unknown as GraphView;
    const camera = new GraphCamera();
    camera.width = 800;
    camera.height = 600;
    const canvas = new RecordingCanvas();
    const painter = new GraphPainter(canvas.context, new GraphStyle(element));
    const plain = { ringed: null, lit: null, picked: null, handle: null, drawing: null };
    painter.paint(view, camera, { ...plain, apart });
    element.remove();
    const words = canvas.calls("fillText").map(({ text, args }) => ({ text, y: args[1] }));
    return { painter, words };
}

describe("folder circles of a phone", () => {
    it("have a name that is too wide under the circle, with no count", () => {
        const { words } = map([["Harvest", 4, 0, 16]]);

        expect(words.map(({ text }) => text)).toEqual(["Harvest"]);
        expect(words[0].y).toBeGreaterThan(300 + 16);
    });

    it("have the name and the count inside when both fit", () => {
        const { words } = map([["Beds", 4, 0, 60]]);

        expect(words.map(({ text }) => text)).toEqual(["Beds", "4 notes"]);
        expect(words.every(({ y }) => Math.abs(y - 300) < 20)).toBe(true);
    });

    it("leave out the name of the smaller folder when two would overlap", () => {
        const close = map([
            ["Harvest", 1, 0, 16],
            ["Orchard", 5, 36, 16],
        ]);
        const far = map([
            ["Harvest", 1, 0, 16],
            ["Orchard", 5, 90, 16],
        ]);

        expect(close.words.map(({ text }) => text)).toEqual(["Orchard"]);
        expect(far.words.map(({ text }) => text).sort()).toEqual(["Harvest", "Orchard"]);
    });

    it("are found under a finger by a name that shows", () => {
        const { painter, words } = map([["Harvest", 4, 0, 16]]);

        expect(painter.folderAt({ x: 400, y: words[0].y })).toBe("Harvest/");
        expect(painter.folderAt({ x: 460, y: words[0].y })).toBeNull();
    });

    it("keep the name and the count in the middle on a wide window", () => {
        const { words } = map([["Harvest", 4, 0, 16]], false);

        expect(words.map(({ text }) => text)).toEqual(["Harvest", "4 notes"]);
    });
});

describe("graph picture", () => {
    it("draws a large graph simply while it moves, and in full at rest", () => {
        const moving = large(600, true);
        expect(moving.calls("quadraticCurveTo")).toHaveLength(0);
        expect(moving.calls("lineTo")).toHaveLength(599);
        expect(moving.calls("fillText").length).toBeLessThanOrEqual(40);
        expect(moving.calls("strokeText")).toHaveLength(0);

        const rest = large(600, false);
        expect(rest.calls("quadraticCurveTo")).toHaveLength(599);
        expect(rest.calls("fillText").length).toBeGreaterThan(100);
        expect(rest.calls("strokeText").length).toBeGreaterThan(100);
    });

    it("keeps the full picture of a small graph while it moves", () => {
        const moving = large(30, true);
        expect(moving.calls("quadraticCurveTo")).toHaveLength(29);
        expect(moving.calls("strokeText")).toHaveLength(30);
    });

    it("fills the ground, or leaves it open for what is behind the picture", () => {
        expect(paint().calls("fillRect")[0].fill).toBe("ground");

        const open = paint("Peas", true);
        expect(open.calls("fillRect")).toHaveLength(0);
        expect(open.calls("clearRect")[0].args).toEqual([0, 0, 800, 600]);
    });

    it("draws the open note larger, in the accent and with a halo", () => {
        const canvas = paint();
        const at = canvas.calls("arc").filter((arc) => arc.args[0] === 300);
        const plain = canvas.calls("arc").find((arc) => arc.args[0] === 100)!;

        expect(at).toHaveLength(2);
        const [halo, dot] = at;
        expect(dot.args[2]).toBeGreaterThan(plain.args[2]);
        expect(halo.args[2]).toBeGreaterThan(dot.args[2]);
        const fills = canvas.calls("fill").map((fill) => fill.fill);
        expect(fills.slice(-2)).toEqual(["halo", "accent"]);
    });

    it("draws the lines of the open note in the accent and the others as thread", () => {
        const canvas = paint();
        const strokes = canvas.calls("stroke").map((one) => one.stroke);

        expect(canvas.calls("quadraticCurveTo")).toHaveLength(1);
        expect(strokes.slice(0, 1)).toEqual(["thread"]);
        expect(new Set(strokes.slice(1))).toEqual(new Set(["accent"]));
    });

    // A canvas smooths a curve in four steps only, which shows as stairs on a bright line.
    it("draws an accent line as short straight pieces that follow the same bend", () => {
        const pieces = paint().calls("lineTo");

        expect(pieces).toHaveLength(32);
        // The first line ends at its note, and its middle stands off the straight line.
        expect(pieces[15].args).toEqual([300, 300]);
        expect(pieces[7].args[1]).not.toBe(300);
    });

    it("fades only the notes that are not near the open note", () => {
        const labels = paint().calls("fillText");
        const alpha = Object.fromEntries(labels.map((label) => [label.text, label.alpha]));

        expect(alpha).toEqual({ Beds: 1, Peas: 1, Soup: 1, Start: 0.6 });
        expect(
            paint(null)
                .calls("fillText")
                .map((label) => label.alpha),
        ).toEqual([1, 1, 1, 1]);
    });

    it("puts each name clear of its dot, on a halo that no line is drawn over", () => {
        const canvas = paint(null);
        const calls = canvas.drawn.map((one) => one.call);
        const halos = canvas.calls("strokeText");

        expect(halos.map((halo) => halo.stroke)).toEqual(["ground", "ground", "ground", "ground"]);
        expect(calls.lastIndexOf("quadraticCurveTo")).toBeLessThan(calls.indexOf("strokeText"));
        // The dot ends 5 px below the middle of the picture; the name is 15 px high.
        const label = canvas.calls("fillText")[0];
        expect(label.args[1] - 15 / 2).toBeGreaterThanOrEqual(300 + 5 + 6);
    });
});
