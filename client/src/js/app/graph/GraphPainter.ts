import type { GraphCamera } from "./GraphCamera";
import type { GraphPaint } from "./GraphPaint";
import type { GraphStyle } from "./GraphStyle";
import type { PictureView } from "./PictureView";
import type { LabelBox } from "./LabelBox";
import { LabelPlacer } from "./LabelPlacer";
import type { Point } from "./Point";
import type { Reach } from "./Reach";
import type { SceneLine } from "./SceneLine";
import type { SceneNode } from "./SceneNode";

/** Draws one frame on a 2D canvas. */
export class GraphPainter {
    // The room between a dot and its name.
    private static readonly CLEAR = 6;
    // The height of a name under a folder circle.
    static readonly UNDER = 18;
    private static readonly BEND = 14;
    private static readonly PIECES = 16;
    // A graph with more lines than this is drawn in a simpler way while it moves: straight
    // lines, and only the most important names, with no halo.
    private static readonly LARGE = 500;
    private static readonly MOVING_NAMES = 40;
    private static readonly THIN = 1.2;
    private static readonly THICK = 9;

    readonly #placer = new LabelPlacer();
    readonly #widths = new Map<string, number>();
    // The names under the folder circles of the last picture.
    #under: LabelBox[] = [];

    constructor(
        private readonly context: CanvasRenderingContext2D,
        private readonly style: GraphStyle,
    ) {}

    // The size of a dot in pixels follows the zoom, but stays visible and calm.
    static radius(node: SceneNode, camera: GraphCamera): number {
        // An island has its real size, because what is inside it does too.
        if (node.island) return node.radius * camera.scale;
        return node.radius * Math.max(0.45, Math.min(1.6, camera.scale));
    }

    // Where the handle for a new link sits, from the middle of the dot.
    static handle(center: Point, radius: number): Point {
        return { x: center.x + radius + 9, y: center.y - radius - 9 };
    }

    // A place with another ground names it for the halos.
    #ground(): string {
        return this.style.token("--graph-ground") || this.style.token("--color-surface");
    }

    paint(view: PictureView, camera: GraphCamera, paint: GraphPaint): void {
        const context = this.context;
        this.#under = [];
        if (paint.clear) {
            context.clearRect(0, 0, camera.width, camera.height);
        } else {
            context.fillStyle = this.#ground();
            context.fillRect(0, 0, camera.width, camera.height);
        }
        this.#grounds(view, camera);
        const at = new Map<string, Point>();
        const nodes = new Map<string, SceneNode>();
        for (const node of view.nodes) {
            const position = view.positionOf(node.path);
            if (!position) continue;
            at.set(node.path, camera.toScreen(position));
            nodes.set(node.path, node);
        }
        const near = new Set<string>();
        for (const line of view.lines) {
            if (line.a === paint.lit) near.add(line.b);
            if (line.b === paint.lit) near.add(line.a);
        }
        const light = !!paint.moving && view.lines.length > GraphPainter.LARGE;
        const islands = [...nodes.values()].filter((node) => node.island);
        for (const node of islands) nodes.delete(node.path);
        const open = islands.filter((node) => node.island?.open);
        const closed = islands.filter((node) => !node.island?.open);
        for (const node of open) this.#ring(node, camera, at);
        this.#lines(view, camera, at, paint, light);
        for (const node of closed) {
            this.#bubble(node, camera, at, this.#strength(node.path, near, paint), !!paint.apart);
        }
        this.#dots(camera, at, nodes, near, paint);
        const taken = paint.apart ? this.#folderNames(closed, camera, at, near, paint) : [];
        this.#names(camera, at, nodes, near, paint, light, taken);
        for (const node of open) this.#title(node, camera, at);
        this.#handle(camera, at, nodes, paint);
    }

    // The circle of each notebook, under everything else.
    #grounds(view: PictureView, camera: GraphCamera): void {
        const context = this.context;
        for (const ground of view.grounds ?? []) {
            context.beginPath();
            this.#circle(camera.toScreen(ground.center), ground.radius * camera.scale);
            context.globalAlpha = 0.035;
            context.fillStyle = this.style.token("--color-ink");
            context.fill();
            context.globalAlpha = 1;
        }
    }

    // The room around the notes of an open island.
    #ring(node: SceneNode, camera: GraphCamera, at: Map<string, Point>): void {
        this.#disc(node, camera, at, 0.08, 0.5);
    }

    // A line that goes on behind a bubble shows through it a little.
    #bubble(
        node: SceneNode,
        camera: GraphCamera,
        at: Map<string, Point>,
        strength: number,
        apart: boolean,
    ): void {
        const context = this.context;
        const center = at.get(node.path) as Point;
        context.globalAlpha = 0.86;
        context.fillStyle = this.#ground();
        context.beginPath();
        this.#circle(center, GraphPainter.radius(node, camera));
        context.fill();
        this.#disc(node, camera, at, 0.24 * strength, 0.7 * strength);
        if (apart && !this.#holds(node, camera)) return;

        const family = this.style.token("--font-writer");
        context.globalAlpha = strength;
        const strong = `700 ${this.style.token("--type-14")} ${family}`;
        // A name that is wider than its bubble needs a halo to be read over the lines.
        const wide = this.#width(node.title, strong) > 1.8 * GraphPainter.radius(node, camera);
        context.font = strong;
        this.#write(node.title, { x: center.x, y: center.y - 8 }, "--color-ink", wide);
        context.font = `400 ${this.style.token("--type-12")} ${family}`;
        this.#write(
            GraphPainter.#count(node),
            { x: center.x, y: center.y + 11 },
            "--color-soft",
            wide,
        );
        context.globalAlpha = 1;
    }

    static #count(node: SceneNode): string {
        const count = node.island?.count ?? 0;
        return count === 1 ? "1 note" : `${count} notes`;
    }

    // Whether the name and the count of a folder fit in its circle.
    #holds(node: SceneNode, camera: GraphCamera): boolean {
        const plain = `400 ${this.style.token("--type-12")} ${this.style.token("--font-writer")}`;
        const width = Math.max(
            this.#width(node.title, this.#strong()),
            this.#width(GraphPainter.#count(node), plain),
        );
        return width <= 1.8 * GraphPainter.radius(node, camera);
    }

    // Writes the names that do not fit in their circles under them. The folder with the most
    // notes goes first. The result is the room that all names of folders take.
    #folderNames(
        closed: SceneNode[],
        camera: GraphCamera,
        at: Map<string, Point>,
        near: Set<string>,
        paint: GraphPaint,
    ): LabelBox[] {
        const inside: LabelBox[] = [];
        const under: LabelBox[] = [];
        for (const node of closed) {
            const center = at.get(node.path) as Point;
            const radius = GraphPainter.radius(node, camera);
            const width = this.#width(node.title, this.#strong()) + 8;
            const left = center.x - width / 2;
            if (this.#holds(node, camera)) {
                const top = center.y - GraphPainter.UNDER;
                const height = 2 * GraphPainter.UNDER;
                inside.push({ path: node.path, left, top, width, height, links: Infinity });
                continue;
            }
            under.push({
                path: node.path,
                left,
                top: center.y + radius + GraphPainter.CLEAR,
                width,
                height: GraphPainter.UNDER,
                links: paint.lit === node.path ? Infinity : (node.island?.count ?? 0),
            });
        }
        const shown = this.#placer.place([...inside, ...under]);
        this.#under = under.filter(({ path }) => shown.has(path));
        for (const { path, left, top, width, height } of this.#under) {
            const node = closed.find((one) => one.path === path) as SceneNode;
            this.context.font = this.#strong();
            this.context.globalAlpha = this.#strength(path, near, paint);
            const middle = { x: left + width / 2, y: top + height / 2 };
            this.#write(node.title, middle, "--color-ink", true);
        }
        this.context.globalAlpha = 1;
        return [...inside, ...this.#under].map((box) => ({ ...box, links: Infinity }));
    }

    // The folder circle whose name under it is at this point of the screen.
    folderAt({ x, y }: Point): string | null {
        const box = this.#under.find(
            ({ left, top, width, height }) =>
                x >= left && x <= left + width && y >= top && y <= top + height,
        );
        return box?.path ?? null;
    }

    // The name of an open island is on the top of its ring.
    #title(node: SceneNode, camera: GraphCamera, at: Map<string, Point>): void {
        const center = at.get(node.path) as Point;
        const family = this.style.token("--font-writer");
        this.context.font = `700 ${this.style.token("--type-14")} ${family}`;
        const top = center.y - GraphPainter.radius(node, camera);
        this.#write(node.title, { x: center.x, y: top }, node.color, true);
    }

    #disc(
        node: SceneNode,
        camera: GraphCamera,
        at: Map<string, Point>,
        fill: number,
        edge: number,
    ): void {
        const context = this.context;
        context.beginPath();
        this.#circle(at.get(node.path) as Point, GraphPainter.radius(node, camera));
        context.fillStyle = this.style.token(node.color);
        context.globalAlpha = fill;
        context.fill();
        context.strokeStyle = this.style.token(node.color);
        context.lineWidth = GraphPainter.THIN;
        context.globalAlpha = edge;
        context.stroke();
        context.globalAlpha = 1;
    }

    // One line of text around a point.
    #write(text: string, at: Point, color: string, halo: boolean): void {
        const context = this.context;
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.lineJoin = "round";
        context.lineWidth = 6;
        context.strokeStyle = this.#ground();
        if (halo) context.strokeText(text, at.x, at.y);
        context.fillStyle = this.style.token(color);
        context.fillText(text, at.x, at.y);
    }

    static #thickness(line: SceneLine): number {
        const more = 1.5 * Math.sqrt((line.weight ?? 1) - 1);
        return Math.min(GraphPainter.THICK, GraphPainter.THIN + more);
    }

    // How far a note and its name go from the middle of its dot, at no more than life size.
    reach(node: SceneNode, open: boolean): Reach {
        if (node.island) {
            // The name of an open island sits on its edge.
            return { side: 0, up: node.island.open ? 12 : 0, down: 0 };
        }
        const family = this.style.token("--font-writer");
        const size = this.style.token(open ? "--type-12" : "--type-11");
        const width = this.#width(node.title, `${open ? 700 : 400} ${size} ${family}`) + 8;
        const radius = open ? node.radius * 1.4 + 2 : node.radius;
        const halo = open ? 9 : 0;
        return {
            side: Math.max(width / 2, radius + halo),
            up: radius + halo,
            down: radius + GraphPainter.CLEAR + (open ? 16 : 15),
        };
    }

    // How far the name under a folder circle goes below its edge.
    static below(): number {
        return GraphPainter.CLEAR + GraphPainter.UNDER;
    }

    // The width of the name on an open island.
    nameWidth(title: string): number {
        return this.#width(title, this.#strong());
    }

    #strong(): string {
        return `700 ${this.style.token("--type-14")} ${this.style.token("--font-writer")}`;
    }

    // Forgets the measured names, for when a font arrives.
    forget(): void {
        this.#widths.clear();
    }

    // Each line has its own stroke: one path with thousands of lines takes much longer to draw.
    // A large graph that moves takes straight lines.
    #lines(
        view: PictureView,
        camera: GraphCamera,
        at: Map<string, Point>,
        paint: GraphPaint,
        light: boolean,
    ): void {
        const context = this.context;
        const lit: { from: Point; to: Point; width: number }[] = [];
        context.strokeStyle = this.style.token("--color-thread");
        for (const line of view.lines) {
            const from = at.get(line.a);
            const to = at.get(line.b);
            if (!from || !to || GraphPainter.#outside(from, to, camera)) continue;
            const width = GraphPainter.#thickness(line);
            context.lineWidth = width;
            const picked = paint.picked?.a === line.a && paint.picked.b === line.b;
            if (picked || paint.lit === line.a || paint.lit === line.b)
                lit.push({ from, to, width });
            else if (!light) this.#line(from, to);
            else {
                context.beginPath();
                context.moveTo(from.x, from.y);
                context.lineTo(to.x, to.y);
                context.stroke();
            }
        }
        context.strokeStyle = this.style.token("--color-accent");
        for (const line of lit) {
            context.lineWidth = line.width + 0.4;
            this.#pieces(line.from, line.to);
        }
        context.lineWidth = 1.6;
        if (paint.drawing) {
            const from = at.get(paint.drawing.from);
            if (!from) return;
            context.beginPath();
            context.setLineDash([6, 5]);
            context.moveTo(from.x, from.y);
            context.lineTo(paint.drawing.to.x, paint.drawing.to.y);
            context.strokeStyle = this.style.token("--color-ink");
            context.stroke();
            context.setLineDash([]);
        }
    }

    // True when no part of the line can be in the picture.
    static #outside(from: Point, to: Point, camera: GraphCamera): boolean {
        const edge = GraphPainter.BEND;
        return (
            Math.max(from.x, to.x) < -edge ||
            Math.min(from.x, to.x) > camera.width + edge ||
            Math.max(from.y, to.y) < -edge ||
            Math.min(from.y, to.y) > camera.height + edge
        );
    }

    // A slight bend. It stays small enough that a pointer on the straight line still finds it.
    static #bend(from: Point, to: Point): Point {
        const [dx, dy] = [to.x - from.x, to.y - from.y];
        const length = Math.hypot(dx, dy) || 1;
        const bend = Math.min(length * 0.08, GraphPainter.BEND) / length;
        return { x: (from.x + to.x) / 2 - dy * bend, y: (from.y + to.y) / 2 + dx * bend };
    }

    #line(from: Point, to: Point): void {
        const middle = GraphPainter.#bend(from, to);
        this.context.beginPath();
        this.context.moveTo(from.x, from.y);
        this.context.quadraticCurveTo(middle.x, middle.y, to.x, to.y);
        this.context.stroke();
    }

    // The same bend, in straight pieces with a stroke each. A canvas on the graphics card smooths
    // a curve in four steps only, which shows as stairs on a bright line; a straight piece is
    // smooth. It costs more, so only the few accent lines take it.
    #pieces(from: Point, to: Point): void {
        const middle = GraphPainter.#bend(from, to);
        let last = from;
        for (let piece = 1; piece <= GraphPainter.PIECES; piece++) {
            const t = piece / GraphPainter.PIECES;
            const [a, b, c] = [(1 - t) ** 2, 2 * (1 - t) * t, t * t];
            const next = {
                x: a * from.x + b * middle.x + c * to.x,
                y: a * from.y + b * middle.y + c * to.y,
            };
            this.context.beginPath();
            this.context.moveTo(last.x, last.y);
            this.context.lineTo(next.x, next.y);
            this.context.stroke();
            last = next;
        }
    }

    // How strongly a note shows: a note that is not near the lit one fades.
    #strength(path: string, near: Set<string>, paint: GraphPaint): number {
        if (!paint.lit || path === paint.lit || path === paint.ringed || near.has(path)) return 1;
        return Number(this.style.token("--opacity-far")) || 1;
    }

    #dots(
        camera: GraphCamera,
        at: Map<string, Point>,
        nodes: Map<string, SceneNode>,
        near: Set<string>,
        paint: GraphPaint,
    ): void {
        const context = this.context;
        const groups = new Map<string, { color: string; alpha: number; dots: SceneNode[] }>();
        for (const node of nodes.values()) {
            if (node.path === paint.ringed) continue;
            const alpha = this.#strength(node.path, near, paint);
            const key = `${node.color} ${alpha}`;
            const group = groups.get(key);
            if (group) group.dots.push(node);
            else groups.set(key, { color: node.color, alpha, dots: [node] });
        }
        for (const { color, alpha, dots } of groups.values()) {
            // The ground first, so that no line shows through a faded dot.
            context.beginPath();
            for (const node of dots) {
                this.#circle(at.get(node.path) as Point, GraphPainter.radius(node, camera));
            }
            if (alpha < 1) {
                context.fillStyle = this.#ground();
                context.fill();
            }
            context.globalAlpha = alpha;
            context.fillStyle = this.style.token(color);
            context.fill();
            context.globalAlpha = 1;
        }
        const open = paint.ringed ? nodes.get(paint.ringed) : undefined;
        if (!open) return;
        const center = at.get(open.path) as Point;
        const radius = this.#size(open, camera, paint);
        context.fillStyle = this.style.token("--color-halo");
        context.beginPath();
        this.#circle(center, radius + 9);
        context.fill();
        context.fillStyle = this.style.token("--color-accent");
        context.beginPath();
        this.#circle(center, radius);
        context.fill();
    }

    #circle(center: Point, radius: number): void {
        this.context.moveTo(center.x + radius, center.y);
        this.context.arc(center.x, center.y, radius, 0, Math.PI * 2);
    }

    // The radius as drawn: the open note is larger.
    #size(node: SceneNode, camera: GraphCamera, paint: GraphPaint): number {
        const radius = GraphPainter.radius(node, camera);
        return node.path === paint.ringed ? radius * 1.4 + 2 : radius;
    }

    #names(
        camera: GraphCamera,
        at: Map<string, Point>,
        nodes: Map<string, SceneNode>,
        near: Set<string>,
        paint: GraphPaint,
        light: boolean,
        taken: LabelBox[],
    ): void {
        const context = this.context;
        const family = this.style.token("--font-writer");
        const plain = `400 ${this.style.token("--type-11")} ${family}`;
        const strong = `700 ${this.style.token("--type-12")} ${family}`;
        let boxes: LabelBox[] = [];
        for (const node of nodes.values()) {
            const center = at.get(node.path) as Point;
            if (center.x < -100 || center.x > camera.width + 100) continue;
            if (center.y < -40 || center.y > camera.height + 40) continue;
            const open = paint.ringed === node.path;
            const width = this.#width(node.title, open ? strong : plain) + 8;
            // The note that the person points at keeps its name, and then the notes near it.
            const first = open || paint.lit === node.path;
            boxes.push({
                path: node.path,
                left: center.x - width / 2,
                top: center.y + this.#size(node, camera, paint) + GraphPainter.CLEAR,
                width,
                height: open ? 16 : 15,
                links: first ? Infinity : node.links + (near.has(node.path) ? 100_000 : 0),
            });
        }
        if (light) {
            boxes.sort((a, b) => b.links - a.links);
            boxes = boxes.slice(0, GraphPainter.MOVING_NAMES);
        }
        const shown = this.#placer.place([...taken, ...boxes]);
        context.textAlign = "center";
        context.textBaseline = "middle";
        context.lineJoin = "round";
        context.lineWidth = 6;
        context.strokeStyle = this.#ground();
        for (const box of boxes) {
            if (!shown.has(box.path)) continue;
            const title = (nodes.get(box.path) as SceneNode).title;
            const x = box.left + box.width / 2;
            const y = box.top + box.height / 2;
            const alpha = this.#strength(box.path, near, paint);
            const bright = alpha < 1 || near.has(box.path) || box.links === Infinity;
            context.font = paint.ringed === box.path ? strong : plain;
            if (!light) context.strokeText(title, x, y);
            context.globalAlpha = alpha;
            // A faded name takes the ink, so that it can still be read.
            context.fillStyle = this.style.token(bright ? "--color-ink" : "--color-soft");
            context.fillText(title, x, y);
            context.globalAlpha = 1;
        }
    }

    #handle(
        camera: GraphCamera,
        at: Map<string, Point>,
        nodes: Map<string, SceneNode>,
        paint: GraphPaint,
    ): void {
        const node = paint.handle ? nodes.get(paint.handle) : undefined;
        if (!node) return;
        const context = this.context;
        const spot = GraphPainter.handle(
            at.get(node.path) as Point,
            GraphPainter.radius(node, camera),
        );
        context.beginPath();
        context.arc(spot.x, spot.y, 7, 0, Math.PI * 2);
        context.fillStyle = this.style.token("--color-lift");
        context.fill();
        context.strokeStyle = this.style.token("--color-ink");
        context.lineWidth = 1.4;
        context.stroke();
        context.beginPath();
        context.moveTo(spot.x - 3.5, spot.y);
        context.lineTo(spot.x + 3.5, spot.y);
        context.moveTo(spot.x, spot.y - 3.5);
        context.lineTo(spot.x, spot.y + 3.5);
        context.stroke();
    }

    #width(title: string, font: string): number {
        const key = `${font}\n${title}`;
        let width = this.#widths.get(key);
        if (width === undefined) {
            this.context.font = font;
            width = this.context.measureText(title).width;
            this.#widths.set(key, width);
        }
        return width;
    }
}
