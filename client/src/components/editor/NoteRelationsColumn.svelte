<script lang="ts">
    import type { NoteBacklink } from "../../js/app/editor/NoteBacklink";
    import type { NoteHeadingLine } from "../../js/app/editor/NoteHeadingLine";
    import NoteGraphMini from "../graph/NoteGraphMini.svelte";
    import RelationsPanel from "../look/panels/RelationsPanel.svelte";
    import Backlink from "../look/rows/Backlink.svelte";

    interface Props {
        repoId: string;
        path: string;
        backlinks: NoteBacklink[];
        headings: NoteHeadingLine[];
        // Changes when the notes around this one change.
        around: string;
        onexpand: () => void;
        onopen: (path: string) => void;
        onheading: (name: string) => void;
    }
    let { repoId, path, backlinks, headings, around, onexpand, onopen, onheading }: Props =
        $props();

    // The dot of a note has its color of the graph.
    let colors = $state.raw(new Map<string, string>());

    function color(of: string): string {
        return `var(${colors.get(of) ?? "--color-quiet"})`;
    }
</script>

{#snippet sentences()}
    {#each backlinks as back (back.path)}
        <Backlink
            title={back.title}
            color={color(back.path)}
            before={back.before}
            link={back.link}
            after={back.after}
            onclick={() => onopen(back.path)}
        />
    {/each}
{/snippet}

{#snippet page()}
    {#each headings as heading, at (at)}
        <button type="button" class="heading" onclick={() => onheading(heading.name)}>
            {heading.label}
        </button>
    {/each}
{/snippet}

<RelationsPanel
    {onexpand}
    children={backlinks.length ? sentences : undefined}
    outline={headings.length ? page : undefined}
>
    {#snippet graph()}
        <NoteGraphMini {repoId} {path} {around} {onopen} oncolors={(found) => (colors = found)} />
    {/snippet}
</RelationsPanel>

<style>
    .heading {
        overflow-wrap: anywhere;
    }

    @media (hover: hover) {
        .heading:hover {
            color: var(--color-ink);
        }
    }

    @media (pointer: coarse) {
        .heading {
            min-height: var(--size-touch);
        }
    }
</style>
