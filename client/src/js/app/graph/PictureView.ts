import type { PlacedNode } from "../../bindings";
import type { GraphTarget } from "./GraphTarget";
import type { Ground } from "./Ground";
import type { Point } from "./Point";
import type { SceneLine } from "./SceneLine";
import type { SceneNode } from "./SceneNode";
import type { Steps } from "./Steps";

/** The notes and lines of one graph picture, and where they are. */
export interface PictureView {
    onchange: () => void;
    readonly nodes: SceneNode[];
    readonly lines: SceneLine[];
    readonly focused: string | null;
    readonly steps: Steps;
    // Only for a picture with a circle around each notebook.
    readonly grounds: Ground[] | undefined;
    focus(path: string | null, steps: Steps): void;
    showMap(
        path: string | null,
        level: string,
        open: string | null,
        exact?: boolean,
    ): {
        nodes: SceneNode[];
        lines: SceneLine[];
        level: string;
        open: string | null;
        notes: number;
        links: number;
    };
    node(path: string): SceneNode | null;
    positionOf(path: string): Point | null;
    tick(): boolean;
    hit(x: number, y: number, slack?: number): GraphTarget | null;
    hold(path: string, x: number, y: number): void;
    place(path: string, x: number, y: number): Promise<void>;
    // Ends a hold with the note at `at` again, and saves no place.
    putBack(path: string, at: Point): void;
    release(path: string): Promise<void>;
    // Lets go of the places that a person gave in what shows now, and gives them.
    reset(): PlacedNode[];
    // Gives the places of a reset back.
    restore(places: PlacedNode[]): void;
    destroy(): void;
}
