<script lang="ts">
    import type { SceneLine } from "../../js/app/graph/SceneLine";
    import type { SceneNode } from "../../js/app/graph/SceneNode";
    import { ContextMenu } from "../../js/app/overlay/ContextMenu";

    interface Props {
        nodes: SceneNode[];
        lines: SceneLine[];
        onopen: (path: string) => void;
        onmenu: (event: KeyboardEvent | MouseEvent, path: string) => void;
    }
    let { nodes, lines, onopen, onmenu }: Props = $props();

    let byPath = $derived(new Map(nodes.map((node) => [node.path, node])));
    let near = $derived.by(() => {
        const all = new Map<string, string[]>();
        for (const { a, b } of lines) {
            all.set(a, [...(all.get(a) ?? []), b]);
            all.set(b, [...(all.get(b) ?? []), a]);
        }
        return all;
    });

    function key(event: KeyboardEvent, path: string): void {
        if (ContextMenu.isMenuKey(event)) onmenu(event, path);
    }
</script>

<nav class="list" aria-label="Notes and their links">
    <ul>
        {#each nodes as node (node.path)}
            <li>
                <button
                    type="button"
                    class="note"
                    onclick={() => onopen(node.path)}
                    onkeydown={(event) => key(event, node.path)}
                    oncontextmenu={(event) => onmenu(event, node.path)}
                >
                    {node.title}
                </button>
                <ul aria-label="Linked to {node.title}">
                    {#each near.get(node.path) ?? [] as path (path)}
                        <li>
                            <button
                                type="button"
                                class="linked"
                                onclick={() => onopen(path)}
                                onkeydown={(event) => key(event, path)}
                                oncontextmenu={(event) => onmenu(event, path)}
                            >
                                {byPath.get(path)?.title}
                            </button>
                        </li>
                    {/each}
                </ul>
            </li>
        {/each}
    </ul>
</nav>

<style>
    /* Out of sight until a key brings the focus into it. */
    .list {
        position: absolute;
        top: 0;
        right: 0;
        bottom: 0;
        width: var(--size-1);
        overflow: hidden;
        opacity: 0;
        pointer-events: none;
    }

    .list:focus-within {
        width: var(--width-pop);
        overflow: auto;
        background: var(--color-base);
        opacity: 1;
        pointer-events: auto;
    }

    ul {
        margin: 0;
        padding: 0 0 0 var(--size-10);
        list-style: none;
    }

    .note {
        font-size: var(--type-13);
        font-weight: 700;
        line-height: var(--leading-28);
    }

    .linked {
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-24);
    }
</style>
