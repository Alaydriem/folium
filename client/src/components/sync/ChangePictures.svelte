<script lang="ts">
    import { untrack } from "svelte";
    import type { Api } from "../../js/app/services/Api";
    import type { VersionPlace } from "../../js/bindings";

    interface Props {
        api: Api;
        repoId: string;
        // None for a new page.
        before: VersionPlace | null;
        after: VersionPlace;
        // False while the screen is hidden.
        shown: boolean;
        small: boolean;
        onopen: (side: "before" | "after") => void;
    }
    let { api, repoId, before, after, shown, small, onopen }: Props = $props();
    const id = $props.id();

    type Side = "before" | "after";
    const sides = $derived([
        ...(before ? [{ side: "before" as Side, label: "Before", place: before }] : []),
        { side: "after" as Side, label: "After", place: after },
    ]);

    // Missing while a picture is made, null when there is none.
    let pictures = $state<Partial<Record<Side, string | null>>>({});
    const asked: Partial<Record<Side, VersionPlace>> = {};

    async function ask(side: Side, place: VersionPlace): Promise<void> {
        if (asked[side] === place) return;
        asked[side] = place;
        // An unknown sync is an error, and has no picture either.
        const picture = await api.pastPicture(repoId, place).catch(() => null);
        if (asked[side] === place) pictures[side] = picture;
    }

    $effect(() => {
        if (!shown) return;
        const wanted = sides;
        untrack(() => wanted.forEach(({ side, place }) => void ask(side, place)));
    });
</script>

<div class={["pictures", { small }]}>
    <div class="cards">
        {#each sides as { side, label } (side)}
            <div class="side">
                <span class="label" aria-hidden="true">{label}</span>
                <button
                    type="button"
                    class="card"
                    aria-label={label}
                    aria-describedby={pictures[side] === null ? `${id}-${side}` : undefined}
                    onclick={() => onopen(side)}
                >
                    {#if pictures[side]}
                        <img src={pictures[side]} alt="" onerror={() => (pictures[side] = null)} />
                    {:else if pictures[side] === null}
                        <span class="none" id="{id}-{side}">
                            No picture. Open the page to see it.
                        </span>
                    {/if}
                </button>
            </div>
        {/each}
    </div>
    <p>{small ? "Tap" : "Press"} a picture to open that page and try it.</p>
</div>

<style>
    .pictures {
        display: flex;
        flex-direction: column;
        gap: var(--size-30);
        container: change-pictures / inline-size;
    }

    .cards {
        display: flex;
        gap: var(--size-24);
    }

    .side {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-10);
        min-width: 0;
    }

    .label {
        color: var(--color-soft);
        font-size: var(--type-14);
        line-height: var(--leading-20);
    }

    .card {
        position: relative;
        display: flex;
        align-items: center;
        justify-content: center;
        width: 100%;
        /* The shape of the picture itself, so that all of it shows. */
        aspect-ratio: 14 / 9;
        overflow: hidden;
        border-radius: var(--radius-group);
        background: var(--color-base);
    }

    img {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: top left;
    }

    .none,
    p {
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .none {
        padding: var(--size-16);
    }

    p {
        margin: 0;
    }

    .small {
        gap: var(--size-22);
    }

    @container change-pictures (max-width: 639.98px) {
        .cards {
            flex-direction: column;
        }
    }
</style>
