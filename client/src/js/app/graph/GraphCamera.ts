import type { Insets } from "./Insets";
import type { Point } from "./Point";
import type { Reach } from "./Reach";

/** Which part of the graph is on screen, and how large. */
export class GraphCamera {
    static readonly MIN = 0.08;
    static readonly MAX = 4;
    // The room that stays free around the names, inside the frame.
    static readonly MARGIN = 24;
    // Below this scale the names are too small to read.
    static readonly READABLE = 0.6;

    // The graph point in the middle of the picture.
    x = 0;
    y = 0;
    scale = 1;
    width = 0;
    height = 0;
    // The height that `fit` keeps free, for the names and for what lies over the picture.
    roomY = 150;
    // The largest scale that `fit` takes.
    most = 1;
    // What lies over the picture. With it, `fit` keeps each dot and its name clear of it.
    frame: Insets | null = null;

    toScreen(point: Point): Point {
        return {
            x: (point.x - this.x) * this.scale + this.width / 2,
            y: (point.y - this.y) * this.scale + this.height / 2,
        };
    }

    toGraph(point: Point): Point {
        return {
            x: (point.x - this.width / 2) / this.scale + this.x,
            y: (point.y - this.height / 2) / this.scale + this.y,
        };
    }

    pan(dx: number, dy: number): void {
        this.x -= dx / this.scale;
        this.y -= dy / this.scale;
    }

    // Zooms so that the graph point under `screen` stays there.
    zoom(screen: Point, factor: number): void {
        const at = this.toGraph(screen);
        this.scale = Math.max(GraphCamera.MIN, Math.min(GraphCamera.MAX, this.scale * factor));
        this.x = at.x - (screen.x - this.width / 2) / this.scale;
        this.y = at.y - (screen.y - this.height / 2) / this.scale;
    }

    // Puts the graph point `point` at the place `screen` of the picture.
    hold(point: Point, screen: Point): void {
        this.x = point.x - (screen.x - this.width / 2) / this.scale;
        this.y = point.y - (screen.y - this.height / 2) / this.scale;
    }

    // Makes a small picture large enough to read the names.
    readable(): void {
        this.scale = Math.max(GraphCamera.READABLE, this.scale);
    }

    // Shows all the points, with room for the names.
    fit(points: Point[], reach: Reach[] = []): void {
        if (points.length === 0 || this.width === 0) return;
        if (this.frame && reach.length === points.length) {
            this.#fitInFrame(points, reach, this.frame);
            return;
        }
        let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
        for (const point of points) {
            left = Math.min(left, point.x);
            right = Math.max(right, point.x);
            top = Math.min(top, point.y);
            bottom = Math.max(bottom, point.y);
        }
        const room = Math.min(120, this.width / 5);
        this.x = (left + right) / 2;
        this.y = (top + bottom) / 2;
        this.scale = Math.max(
            GraphCamera.MIN,
            Math.min(
                this.most,
                (this.width - room) / Math.max(1, right - left),
                (this.height - this.roomY) / Math.max(1, bottom - top),
            ),
        );
    }

    // Puts the middle of the free part of the picture on a point of the graph.
    center(point: Point): void {
        const { top, right, bottom, left } = this.frame ?? { top: 0, right: 0, bottom: 0, left: 0 };
        this.x = point.x + (right - left) / 2 / this.scale;
        this.y = point.y + (bottom - top) / 2 / this.scale;
    }

    // Moves the picture back by the smallest step that shows a dot, when none is in the free part.
    keep(points: Point[]): void {
        const { top, right, bottom, left } = this.frame ?? { top: 0, right: 0, bottom: 0, left: 0 };
        const margin = GraphCamera.MARGIN;
        const [lowX, highX] = [left + margin, this.width - right - margin];
        const [lowY, highY] = [top + margin, this.height - bottom - margin];
        if (highX <= lowX || highY <= lowY) return;
        let back: Point | null = null;
        let least = Infinity;
        for (const point of points) {
            const at = this.toScreen(point);
            const x = Math.max(lowX, Math.min(highX, at.x)) - at.x;
            const y = Math.max(lowY, Math.min(highY, at.y)) - at.y;
            const far = Math.hypot(x, y);
            if (far >= least) continue;
            least = far;
            back = { x, y };
            if (far === 0) return;
        }
        if (back) this.pan(back.x, back.y);
    }

    // The names keep their size at each zoom, so the scale that fits is searched for.
    #fitInFrame(points: Point[], reach: Reach[], frame: Insets): void {
        const margin = 2 * GraphCamera.MARGIN;
        const width = this.width - frame.left - frame.right - margin;
        const height = this.height - frame.top - frame.bottom - margin;
        const span = (scale: number, across: boolean) => {
            let [low, high] = [Infinity, -Infinity];
            points.forEach((point, at) => {
                const place = (across ? point.x : point.y) * scale;
                const { side, up, down } = reach[at];
                low = Math.min(low, place - (across ? side : up));
                high = Math.max(high, place + (across ? side : down));
            });
            return { low, high };
        };
        const fits = (scale: number) => {
            const [x, y] = [span(scale, true), span(scale, false)];
            return x.high - x.low <= width && y.high - y.low <= height;
        };
        let [small, large] = [GraphCamera.MIN, this.most];
        if (fits(large)) small = large;
        for (let turn = 0; turn < 20 && small < large; turn++) {
            const middle = (small + large) / 2;
            if (fits(middle)) small = middle;
            else large = middle;
        }
        this.scale = small;
        const [x, y] = [span(small, true), span(small, false)];
        this.center({ x: (x.low + x.high) / 2 / small, y: (y.low + y.high) / 2 / small });
    }
}
