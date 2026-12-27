import type { GraphData } from "../../bindings";
import type { RepoLook } from "../RepoLook";
import { FolderPalette } from "./FolderPalette";
import type { SceneLine } from "./SceneLine";
import type { SceneNode } from "./SceneNode";

/** The notes and lines that show, after the left-out folders and the unlinked notes. */
export class GraphScene {
    readonly nodes: SceneNode[];
    readonly lines: SceneLine[];
    readonly unlinked: number;
    readonly palette: FolderPalette;

    constructor(data: GraphData, leftOut: string[], showUnlinked: boolean, look?: RepoLook) {
        const kept = data.nodes.filter((node) => !GraphScene.isUnder(node.folder, leftOut));
        const paths = new Set(kept.map((node) => node.path));
        const lines = new Map<string, SceneLine>();
        const degree = new Map<string, number>();
        for (const edge of data.edges) {
            if (edge.a === edge.b || !paths.has(edge.a) || !paths.has(edge.b)) continue;
            const [a, b] = edge.a < edge.b ? [edge.a, edge.b] : [edge.b, edge.a];
            const key = `${a}\n${b}`;
            const known = lines.get(key);
            if (known) {
                known.links.push(...edge.links);
                continue;
            }
            lines.set(key, { a, b, links: [...edge.links] });
            degree.set(a, (degree.get(a) ?? 0) + 1);
            degree.set(b, (degree.get(b) ?? 0) + 1);
        }
        this.palette = new FolderPalette(data.nodes, kept, look);
        this.unlinked = kept.filter((node) => !degree.has(node.path)).length;
        this.lines = [...lines.values()];
        this.nodes = kept
            .filter((node) => showUnlinked || degree.has(node.path))
            .map((node) => ({
                path: node.path,
                title: node.title,
                folder: node.folder,
                links: degree.get(node.path) ?? 0,
                color: this.palette.color(node.folder),
                radius: GraphScene.radius(degree.get(node.path) ?? 0),
            }))
            .sort((a, b) => (a.path < b.path ? -1 : 1));
    }

    static isUnder(folder: string, folders: string[]): boolean {
        return folders.some((out) => folder === out || folder.startsWith(`${out}/`));
    }

    // From 10 px across for one link to 22 px for a hub.
    static radius(links: number): number {
        return Math.min(22, Math.max(10, 7 + 3.4 * Math.sqrt(links))) / 2;
    }
}
