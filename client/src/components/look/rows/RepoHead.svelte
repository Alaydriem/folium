<script lang="ts">
    import type { Snippet } from "svelte";
    import type { HTMLButtonAttributes } from "svelte/elements";
    import Glyph from "../parts/Glyph.svelte";
    import RoundButton from "../parts/RoundButton.svelte";

    // Other attributes go to the repo button.
    interface Props extends HTMLButtonAttributes {
        name?: string;
        onswitch?: (event: MouseEvent) => void;
        onsearch?: () => void;
        // Takes the place of the search button.
        end?: Snippet;
    }
    let {
        name = "Garden journal",
        onswitch,
        onsearch,
        end,
        class: extra,
        ...rest
    }: Props = $props();
</script>

<div class={["head", extra]}>
    <button type="button" aria-haspopup="menu" {...rest} class="repo" onclick={onswitch}>
        <img class="mark" src="/images/folium-mark.svg" alt="" draggable="false" />
        <span class="name">{name}</span>
        <span class="down"><Glyph name="down" color="var(--color-quiet)" /></span>
    </button>
    {#if end}
        {@render end()}
    {:else}
        <RoundButton aria-label="Search" onclick={onsearch} />
    {/if}
</div>

<style>
    .head {
        display: flex;
        flex: none;
        align-items: center;
        justify-content: space-between;
        gap: var(--size-10);
        width: 100%;
        height: var(--size-36);
        padding: 0 var(--size-6) 0 0;
    }

    .repo {
        display: flex;
        align-items: center;
        gap: var(--size-10);
        min-width: 0;
        height: 100%;
        padding: 0 var(--size-9);
        border-radius: var(--radius-row);
    }

    .mark {
        flex: none;
        width: var(--size-22);
        height: var(--size-22);
    }

    .name {
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-14);
        font-weight: 700;
        line-height: var(--leading-20);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .down {
        --glyph-size: var(--size-13);
        display: flex;
        flex: none;
    }

    @media (hover: hover) {
        .repo:hover {
            background: var(--color-lift);
        }
    }

    .repo:active {
        background: var(--color-hair);
    }

    @media (pointer: coarse) {
        .head {
            height: var(--size-touch);
        }
    }

    @container folium (max-width: 559.98px) {
        .head {
            --round-size: var(--size-44);
            gap: var(--size-13);
            height: var(--size-52);
            padding: 0;
        }

        .repo {
            gap: var(--size-13);
            padding: 0;
        }

        .mark {
            width: var(--size-28);
            height: var(--size-28);
        }

        .name {
            font-size: var(--type-24);
            line-height: var(--leading-32);
            letter-spacing: var(--tracking-head);
        }

        .down {
            --glyph-size: var(--size-16);
        }
    }
</style>
