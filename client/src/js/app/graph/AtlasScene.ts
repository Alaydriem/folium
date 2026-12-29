import type { SceneLine } from "./SceneLine";
import type { SceneNode } from "./SceneNode";
import { AtlasKey } from "./AtlasKey";

/** The notes and lines of one notebook, under keys that name the notebook. */
export class AtlasScene {
    static node(id: string, node: SceneNode): SceneNode {
        return { ...node, path: AtlasKey.of(id, node.path) };
    }

    static line(id: string, line: SceneLine): SceneLine {
        return {
            ...line,
            a: AtlasKey.of(id, line.a),
            b: AtlasKey.of(id, line.b),
            links: line.links.map((link) => ({
                ...link,
                from_path: AtlasKey.of(id, link.from_path),
                to_path: link.to_path === null ? link.to_path : AtlasKey.of(id, link.to_path),
            })),
        };
    }
}
