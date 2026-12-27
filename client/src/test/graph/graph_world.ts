import { writable } from "svelte/store";
import type { GraphData, GraphLayout, GraphLayoutChange } from "../../js/bindings";
import { LookManager } from "../../js/app/LookManager";
import { GraphManager } from "../../js/app/graph/GraphManager";
import { GraphView } from "../../js/app/graph/GraphView";
import { FakeApi } from "../fake_api";

/** Made-up notes for the graph, and an `Api` that records each change of the layout. */
export class GraphWorld {
    readonly api = new FakeApi();
    readonly changes: GraphLayoutChange[] = [];
    layout: GraphLayout = { placed: [], left_out: [], damaged_copy: null };
    data: GraphData = { nodes: [], edges: [] };

    constructor() {
        this.api.getGraph = async () => structuredClone(this.data);
        this.api.getGraphLayout = async () => structuredClone(this.layout);
        this.api.setGraphLayout = async (_repo, change) => {
            this.changes.push(structuredClone(change));
        };
        this.add("Garden/Beds", "Garden/Tools", "Kitchen/Bread", "Kitchen/Soup", "Loose");
        this.link("Garden/Beds", "Garden/Tools");
        this.link("Garden/Tools", "Kitchen/Bread");
        this.link("Kitchen/Bread", "Kitchen/Soup");
    }

    add(...names: string[]): void {
        for (const name of names) {
            const parts = name.split("/");
            const title = parts.pop() as string;
            this.data.nodes.push({
                path: `${name}.md`,
                title,
                folder: parts.join("/"),
                links: 0,
            });
        }
    }

    link(a: string, b: string): void {
        this.data.edges.push({ a: `${a}.md`, b: `${b}.md`, links: [] });
        for (const node of this.data.nodes) {
            if (node.path === `${a}.md` || node.path === `${b}.md`) node.links += 1;
        }
    }

    manager(): GraphManager {
        const looks = new LookManager(this.api, this.api.events, writable({}));
        return new GraphManager(this.api, "sample", looks);
    }

    async view(): Promise<GraphView> {
        const manager = this.manager();
        await manager.load();
        return new GraphView(manager);
    }
}
