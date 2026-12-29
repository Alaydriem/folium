import type { CanvasHooks } from "./CanvasHooks";
import { GraphCamera } from "./GraphCamera";
import { GraphPainter } from "./GraphPainter";
import { GraphStyle } from "./GraphStyle";
import type { Insets } from "./Insets";
import type { GraphTarget } from "./GraphTarget";
import type { PictureView } from "./PictureView";
import type { Point } from "./Point";
import type { Press } from "./Press";

/**
 * The picture on screen and the pointer on it. It draws only when something changed or the
 * layout still moves.
 */
export class GraphCanvas {
    // A pointer that moves less than this many pixels is a click.
    static readonly SLOP = 4;
    // A finger slides more than a mouse does while it taps.
    static readonly TOUCH_SLOP = 10;
    static readonly HOLD = 500;
    // The picture is at rest this long after the last move by a hand.
    static readonly REST = 150;
    // The second click of a double click comes in this time.
    static readonly DOUBLE = 500;
    // The names of a map keep their size, so a small map can fill more of the picture.
    static readonly MAP = 1.6;

    readonly camera = new GraphCamera();
    // True when the ground is left open, so that what is behind the picture shows.
    clear = false;
    // What lies over the picture at this time. With it, the first view keeps the names clear.
    insets: (() => Insets) | null = null;

    // Whether the picture is that of a phone, where names of folders stand under small circles.
    apart: (() => boolean) | null = null;

    // Called after each frame, for what lies over the picture at places of the graph.
    painted: (() => void) | null = null;

    #painter: GraphPainter | null = null;
    #observer: ResizeObserver | null = null;
    #frame = 0;
    #active = true;
    // The picture follows the layout until the person moves it.
    #follow = true;
    #hovered: string | null = null;
    #picked: { a: string; b: string } | null = null;
    #found: string | null = null;
    // A note that the next picture puts in the middle.
    #centre: Point | null = null;
    #press: Press | null = null;
    // What was clicked last. The next click there may be half of a double click.
    #clicked: { at: Point; time: number; path: string; waits: boolean } | null = null;
    #pointers = new Map<number, Point>();
    #holdTimer: ReturnType<typeof setTimeout> | null = null;
    #restTimer: ReturnType<typeof setTimeout> | null = null;
    // When a hand last moved the picture or a note.
    #touched = -Infinity;
    #listeners = new AbortController();

    constructor(
        private readonly canvas: HTMLCanvasElement,
        private readonly view: PictureView,
        private readonly hooks: CanvasHooks,
    ) {
        const context = canvas.getContext("2d");
        if (context) this.#painter = new GraphPainter(context, new GraphStyle(canvas));
        view.onchange = () => this.draw();
        const signal = this.#listeners.signal;
        canvas.addEventListener("pointerdown", (event) => this.#down(event), { signal });
        canvas.addEventListener("pointermove", (event) => this.#move(event), { signal });
        canvas.addEventListener("pointerup", (event) => this.#up(event), { signal });
        canvas.addEventListener("pointercancel", (event) => this.#cancel(event), { signal });
        canvas.addEventListener("pointerleave", () => this.#hover(null), { signal });
        canvas.addEventListener("wheel", (event) => this.#wheel(event), {
            signal,
            passive: false,
        });
        canvas.addEventListener("contextmenu", (event) => this.#context(event), { signal });
        if (typeof ResizeObserver !== "undefined") {
            this.#observer = new ResizeObserver(() => this.#resize());
            this.#observer.observe(canvas);
        }
        this.#watchScale();
        document.fonts?.ready.then(() => this.draw());
        // A name is measured before its font is there; it is measured again when the font comes.
        document.fonts?.addEventListener?.(
            "loadingdone",
            () => {
                this.#painter?.forget();
                this.draw();
            },
            { signal },
        );
        this.#resize();
    }

    setActive(active: boolean): void {
        this.#active = active;
        if (active) this.draw();
    }

    // Puts one note in the middle of the picture and marks it.
    show(path: string): void {
        const at = this.view.positionOf(path);
        if (!at) return;
        this.#follow = false;
        this.#found = path;
        this.#centre = at;
        this.camera.scale = Math.max(1, this.camera.scale);
        this.draw();
    }

    // Keeps the picture where it is while the layout or the cards change.
    stay(): void {
        this.#follow = false;
    }

    refit(): void {
        this.#follow = true;
        this.#found = null;
        this.draw();
    }

    // Runs a change of the picture, with the note at the same place on the screen after it.
    keepAt(path: string, change: () => void): void {
        const before = this.view.positionOf(path);
        const screen = before && this.camera.toScreen(before);
        this.#follow = false;
        this.#found = null;
        change();
        const after = this.view.positionOf(path);
        // A note that one of the two pictures does not have leaves nothing to hold on to.
        if (screen && after) this.camera.hold(after, screen);
        else this.#follow = true;
        this.draw();
    }

    unpick(): void {
        this.#picked = null;
        this.draw();
    }

    draw(): void {
        if (this.#frame || !this.#active) return;
        this.#frame = requestAnimationFrame(() => this.#render());
    }

    destroy(): void {
        cancelAnimationFrame(this.#frame);
        this.#clearHold();
        if (this.#restTimer) clearTimeout(this.#restTimer);
        this.#observer?.disconnect();
        this.#listeners.abort();
        this.view.onchange = () => {};
    }

    #render(): void {
        this.#frame = 0;
        const moved = this.view.tick();
        this.#size();
        const focused = this.view.focused;
        this.camera.frame = this.insets?.() ?? null;
        const map = this.view.steps === "map" && !this.view.grounds;
        this.camera.most = map ? GraphCanvas.MAP : 1;
        // An island that opened under the pointer is not lit any more.
        if (this.#hovered && this.view.node(this.#hovered)?.island?.open) this.#hovered = null;
        if (this.#follow) this.#fit(focused);
        if (this.#centre) this.camera.center(this.#centre);
        this.#centre = null;
        const drawing =
            this.#press?.kind === "link"
                ? { from: this.#press.path as string, to: this.#press.last }
                : null;
        this.#painter?.paint(this.view, this.camera, {
            ringed: this.#found ?? focused,
            lit: this.#hovered ?? this.#found ?? focused,
            picked: this.#picked,
            handle: this.#press || this.#isIsland(this.#hovered) ? null : this.#hovered,
            drawing,
            clear: this.clear,
            apart: this.apart?.() ?? false,
            moving: moved || this.#handled(),
        });
        this.painted?.();
        if (moved) this.draw();
    }

    #isIsland(path: string | null): boolean {
        return path !== null && !!this.view.node(path)?.island;
    }

    // True shortly after a hand moved something. A draw of the picture at rest then follows.
    #handled(): boolean {
        const left = this.#touched + GraphCanvas.REST - performance.now();
        if (left <= 0) return false;
        if (this.#restTimer) clearTimeout(this.#restTimer);
        this.#restTimer = setTimeout(() => this.draw(), left);
        return true;
    }

    #points(): Point[] {
        return this.view.nodes.map((node) => this.view.positionOf(node.path) as Point);
    }

    #fit(focused: string | null): void {
        // A circle around a notebook holds its notes, so its edges are what must show.
        const grounds = this.view.grounds;
        if (grounds) {
            const corners = grounds.flatMap(({ center, radius }) => [
                { x: center.x - radius, y: center.y - radius },
                { x: center.x + radius, y: center.y + radius },
            ]);
            const none = corners.map(() => ({ side: 0, up: 0, down: 0 }));
            return this.camera.fit(corners, none);
        }
        const points = this.#points();
        const painter = this.#painter;
        if (!this.camera.frame || !painter) return this.camera.fit(points);
        const reach = this.view.nodes.map((node) => painter.reach(node, node.path === focused));
        // An island grows with the picture, so its edges count and not its middle.
        this.view.nodes.forEach(({ island, radius }, index) => {
            if (!island) return;
            const { x, y } = points[index];
            points[index] = { x: x - radius, y: y - radius };
            points.push({ x: x + radius, y: y + radius });
            const named = !island.open && this.apart?.();
            reach.push({ side: 0, up: 0, down: named ? GraphPainter.below() : 0 });
        });
        this.camera.fit(points, reach);
    }

    #resize(): void {
        this.#size();
        this.draw();
    }

    // The canvas has one pixel for each pixel of the screen, so that no name is stretched.
    #size(): void {
        const ratio = window.devicePixelRatio || 1;
        const { clientWidth: width, clientHeight: height } = this.canvas;
        this.camera.width = width;
        this.camera.height = height;
        const [across, down] = [Math.round(width * ratio), Math.round(height * ratio)];
        if (this.canvas.width === across && this.canvas.height === down) return;
        this.canvas.width = across;
        this.canvas.height = down;
        this.canvas.getContext("2d")?.setTransform(ratio, 0, 0, ratio, 0, 0);
    }

    // The size on screen stays the same when the window moves to a screen with another scale,
    // so the observer of the size says nothing then.
    #watchScale(): void {
        if (typeof matchMedia !== "function") return;
        // A range, because a ratio with many decimals does not match itself.
        const ratio = window.devicePixelRatio || 1;
        const query = `(min-resolution: ${ratio - 0.01}dppx) and (max-resolution: ${ratio + 0.01}dppx)`;
        matchMedia(query)?.addEventListener(
            "change",
            () => {
                this.#watchScale();
                this.draw();
            },
            { once: true, signal: this.#listeners.signal },
        );
    }

    #point(event: MouseEvent): Point {
        const box = this.canvas.getBoundingClientRect();
        return { x: event.clientX - box.left, y: event.clientY - box.top };
    }

    #target(at: Point): GraphTarget | null {
        const spot = this.camera.toGraph(at);
        const hit = this.view.hit(spot.x, spot.y, 8 / this.camera.scale);
        if (hit?.kind === "node" && !this.view.node(hit.path)?.island?.open) return hit;
        const named = this.#named(at) ?? this.#painter?.folderAt(at);
        return named ? { kind: "node", path: named } : hit;
    }

    // The open island whose name is under the pointer. The name is drawn on the top of its ring.
    #named(at: Point): string | null {
        const node = this.view.nodes.find((one) => one.island?.open);
        const position = node ? this.view.positionOf(node.path) : null;
        if (!node || !position) return null;
        const center = this.camera.toScreen(position);
        const half = (this.#painter?.nameWidth(node.title) ?? 0) / 2 + 6;
        const top = center.y - GraphPainter.radius(node, this.camera);
        return Math.abs(at.x - center.x) <= half && Math.abs(at.y - top) <= 10 ? node.path : null;
    }

    #onHandle(at: Point): boolean {
        const node = this.#hovered ? this.view.node(this.#hovered) : null;
        if (node?.island) return false;
        const position = node ? this.view.positionOf(node.path) : null;
        if (!node || !position) return false;
        const spot = GraphPainter.handle(
            this.camera.toScreen(position),
            GraphPainter.radius(node, this.camera),
        );
        return Math.hypot(spot.x - at.x, spot.y - at.y) <= 10;
    }

    #down(event: PointerEvent): void {
        if (event.button !== 0) return;
        const at = this.#point(event);
        this.canvas.setPointerCapture?.(event.pointerId);
        this.#pointers.set(event.pointerId, at);
        if (this.#pointers.size > 1) {
            this.#clearHold();
            this.#putBack();
            this.#press = null;
            return;
        }
        const target = this.#target(at);
        const press: Press = {
            kind: "pan",
            path: null,
            line: null,
            grip: { x: 0, y: 0 },
            place: null,
            start: at,
            last: at,
            moved: false,
        };
        if (this.#onHandle(at)) {
            press.kind = "link";
            press.path = this.#hovered;
        } else if (target?.kind === "node") {
            // The ground of an open island moves the picture, as any other ground. Its name
            // moves the island.
            const ground = this.view.node(target.path)?.island?.open;
            if (!ground || this.#named(at) === target.path) press.kind = "node";
            press.path = target.path;
            const [middle, spot] = [this.view.positionOf(target.path), this.camera.toGraph(at)];
            if (middle) {
                press.grip = { x: middle.x - spot.x, y: middle.y - spot.y };
                press.place = { ...middle };
            }
        } else if (target?.kind === "line") {
            press.line = { a: target.a, b: target.b };
        }
        this.#press = press;
        if (event.pointerType === "touch" && press.kind === "node") {
            this.#holdTimer = setTimeout(() => {
                this.#press = null;
                this.hooks.menu(event, press.path as string);
            }, GraphCanvas.HOLD);
        }
    }

    #move(event: PointerEvent): void {
        const at = this.#point(event);
        if (this.#pointers.size > 1) return this.#pinch(event.pointerId, at);
        const press = this.#press;
        if (!press) {
            const plus = this.#onHandle(at);
            if (plus) {
                this.canvas.style.cursor = "pointer";
                return;
            }
            const target = this.#target(at);
            const node = target?.kind === "node" ? this.view.node(target.path) : null;
            this.#hover(node && !node.island?.open ? node.path : null);
            const cursors = { node: node?.island ? "pointer" : "grab", line: "pointer" };
            const cursor = target ? cursors[target.kind] : "default";
            this.canvas.style.cursor = node?.island?.open && this.#named(at) ? "grab" : cursor;
            return;
        }
        const slop = event.pointerType === "touch" ? GraphCanvas.TOUCH_SLOP : GraphCanvas.SLOP;
        const far = Math.hypot(at.x - press.start.x, at.y - press.start.y) > slop;
        if (!press.moved && !far) return;
        press.moved = true;
        this.#clearHold();
        this.#follow = false;
        if (press.kind === "pan") {
            this.camera.pan(at.x - press.last.x, at.y - press.last.y);
            this.camera.keep(this.#points());
        } else if (press.kind === "node") {
            const spot = this.camera.toGraph(at);
            this.view.hold(press.path as string, spot.x + press.grip.x, spot.y + press.grip.y);
        }
        press.last = at;
        if (press.kind !== "link") this.#touched = performance.now();
        this.draw();
    }

    #up(event: PointerEvent): void {
        this.#pointers.delete(event.pointerId);
        this.#clearHold();
        const press = this.#press;
        if (!press) return;
        this.#press = null;
        const at = this.#point(event);
        if (!press.moved && this.#isSecond(at, event)) return this.#again();
        if (press.kind === "link" && !press.moved) {
            this.hooks.ask(press.path as string);
        } else if (press.kind === "link") {
            const target = this.#target(at);
            if (target?.kind === "node" && target.path !== press.path) {
                if (!this.view.node(target.path)?.island) {
                    this.hooks.link(press.path as string, target.path);
                }
            }
        } else if (press.kind === "node") {
            if (press.moved) {
                const spot = this.camera.toGraph(at);
                const { x, y } = press.grip;
                void this.view.place(press.path as string, spot.x + x, spot.y + y);
            } else this.#click(press.path as string, at);
        } else if (!press.moved && press.path) {
            this.#click(press.path, at);
        } else if (!press.moved) {
            this.#picked = press.line;
            this.#found = null;
            this.hooks.pick(press.line);
            if (!press.line) this.hooks.bare?.(event);
        }
        this.draw();
    }

    #click(path: string, at: Point): void {
        const clicked = { at, time: performance.now(), path, waits: false };
        this.#clicked = clicked;
        if (!this.hooks.open(path)) return;
        clicked.waits = true;
        // A note that was found before is not the chosen one any more.
        this.#found = null;
    }

    // The second tap of a double tap is for the note of the first one, also when the picture
    // changed and something else is under it now.
    #again(): void {
        const first = this.#clicked as { path: string; waits: boolean };
        if (!first.waits) return;
        first.waits = false;
        this.hooks.open(first.path);
        this.draw();
    }

    // The first click changed what shows, so something else can be under the second one.
    #isSecond(at: Point, event: PointerEvent): boolean {
        const first = this.#clicked;
        if (!first || performance.now() - first.time > GraphCanvas.DOUBLE) return false;
        const slop = event.pointerType === "touch" ? GraphCanvas.TOUCH_SLOP : GraphCanvas.SLOP;
        return Math.hypot(first.at.x - at.x, first.at.y - at.y) <= 2 * slop;
    }

    #cancel(event: PointerEvent): void {
        this.#pointers.delete(event.pointerId);
        this.#clearHold();
        this.#putBack();
        this.#press = null;
        this.draw();
    }

    // What a finger began to move goes back when its press ends with no drop: a second finger
    // makes a pinch of it, or the pointer is canceled.
    #putBack(): void {
        const press = this.#press;
        if (press?.kind !== "node" || !press.moved || !press.place) return;
        this.view.putBack(press.path as string, press.place);
    }

    #pinch(id: number, at: Point): void {
        const old = this.#pointers.get(id);
        const other = [...this.#pointers].find(([key]) => key !== id)?.[1];
        if (!old || !other) return;
        const before = Math.hypot(old.x - other.x, old.y - other.y);
        const after = Math.hypot(at.x - other.x, at.y - other.y);
        const middle = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 };
        this.#pointers.set(id, at);
        this.#follow = false;
        this.camera.pan((at.x - old.x) / 2, (at.y - old.y) / 2);
        if (before > 0) this.camera.zoom(middle, after / before);
        this.camera.keep(this.#points());
        this.#touched = performance.now();
        this.draw();
    }

    #wheel(event: WheelEvent): void {
        event.preventDefault();
        this.#follow = false;
        this.camera.zoom(this.#point(event), Math.exp(-event.deltaY * 0.0015));
        this.camera.keep(this.#points());
        this.#touched = performance.now();
        this.draw();
    }

    #context(event: MouseEvent): void {
        const target = this.#target(this.#point(event));
        if (target?.kind !== "node") return;
        this.#clearHold();
        this.#press = null;
        this.hooks.menu(event, target.path);
    }

    #hover(path: string | null): void {
        if (path === this.#hovered) return;
        this.#hovered = path;
        this.draw();
    }

    #clearHold(): void {
        if (this.#holdTimer) clearTimeout(this.#holdTimer);
        this.#holdTimer = null;
    }
}
