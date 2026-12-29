<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLButtonAttributes } from "svelte/elements";
    import Glyph from "../parts/Glyph.svelte";
    import Preview from "../parts/Preview.svelte";
    import RepoTile from "../parts/RepoTile.svelte";
    import type { IconName } from "../parts/IconName";

    interface Props extends HTMLButtonAttributes {
        title?: string;
        // Which notes use it.
        used?: string;
        picture?: Snippet;
        // The notebook of the file, named when several are in view.
        notebook?: { name: string; color: string; icon: IconName };
        // Given for a card that can be picked, which then has a round check mark.
        picked?: boolean;
        // Some card of the list is picked.
        picking?: boolean;
    }
    let {
        title = "",
        used = "",
        picture,
        notebook,
        picked,
        picking = false,
        class: extra,
        ...rest
    }: Props = $props();
</script>

<button
    type="button"
    aria-label={title}
    {...rest}
    aria-pressed={picking ? picked : undefined}
    class={["artifact-card", { picked, picking }, extra]}
>
    {#if picked !== undefined}
        <span class="mark" aria-hidden="true">
            {#if picked}<Glyph name="check" color="var(--color-on-accent)" />{/if}
        </span>
    {/if}
    {#if picture}{@render picture()}{:else}<Preview />{/if}
    <span class="words">
        {#if notebook}
            <RepoTile color={notebook.color} icon={notebook.icon} />
        {/if}
        <span class="lines">
            <span class="title">{title}</span>
            {#if notebook}
                <span class="used">
                    <bdi class="notebook">{notebook.name}</bdi>{used
                        ? `, ${used.charAt(0).toLowerCase()}${used.slice(1)}`
                        : ""}
                </span>
            {:else if used}
                <span class="used">{used}</span>
            {/if}
        </span>
    </span>
</button>

<style>
    .artifact-card {
        position: relative;
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-11);
        width: 100%;
        min-width: 0;
        border-radius: var(--radius-card);
    }

    /* The mark and the edge lie over the picture, so no card changes its height. */
    .mark {
        --glyph-size: var(--size-16);
        position: absolute;
        top: var(--size-12);
        left: var(--size-12);
        z-index: var(--layer-handle);
        display: flex;
        align-items: center;
        justify-content: center;
        width: var(--size-26);
        height: var(--size-26);
        border: var(--size-2) solid var(--color-soft);
        border-radius: var(--radius-round);
        background: var(--color-raised-on-picture);
        opacity: 0;
        pointer-events: none;
    }

    .picked .mark {
        border-color: var(--color-accent);
        background: var(--color-accent);
        opacity: 1;
        pointer-events: auto;
    }

    /* The front picture of a set starts below its two edges. */
    :global(.stacked) .mark {
        top: calc(var(--size-12) + 2 * var(--size-7));
    }

    .picked :global(.picture)::after {
        content: "";
        position: absolute;
        inset: 0;
        border: var(--size-2) solid var(--color-accent);
        border-radius: inherit;
        pointer-events: none;
    }

    @media (hover: hover) {
        .artifact-card:hover .mark {
            opacity: 1;
            pointer-events: auto;
        }
    }

    /* Where there is no pointer, or on a phone, every card shows what a tap does. */
    @media (hover: none) {
        .picking .mark {
            opacity: 1;
            pointer-events: auto;
        }
    }

    @container folium (max-width: 559.98px) {
        .picking .mark {
            opacity: 1;
            pointer-events: auto;
        }
    }

    .words {
        --tile-size: var(--size-30);
        --tile-mark: var(--size-18);
        display: flex;
        align-items: center;
        gap: var(--size-10);
        width: 100%;
        min-width: 0;
    }

    .lines {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-1);
        min-width: 0;
    }

    .notebook {
        color: var(--color-soft);
        font-weight: 700;
    }

    .title,
    .used {
        overflow: hidden;
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .title {
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
    }

    .used {
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--size-19);
    }

    @media (hover: hover) {
        .artifact-card:hover .title {
            text-decoration: underline;
        }
    }
</style>
