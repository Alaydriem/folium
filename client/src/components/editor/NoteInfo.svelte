<script lang="ts">
    import { onMount } from "svelte";
    import type { CountedText } from "../../js/app/editor/CountedText";
    import { NoteCounts } from "../../js/app/editor/NoteCounts";
    import { NoteDatesText } from "../../js/app/editor/NoteDatesText";
    import type { NoteTarget } from "../../js/app/editor/NoteTarget";
    import type { NoteDates } from "../../js/bindings";
    import Glyph from "../look/parts/Glyph.svelte";
    import type { GlyphName } from "../look/parts/GlyphName";
    import FactRow from "../look/rows/FactRow.svelte";
    import SectionLabel from "../look/rows/SectionLabel.svelte";

    interface Props {
        counts: CountedText;
        // Null while no text is selected.
        selected: CountedText | null;
        dates: NoteDates | null | "failed";
        // Takes the place of the dates, which only a notebook has.
        folder?: string;
        media: NoteTarget[];
        files: NoteTarget[];
        onfollow: (target: NoteTarget, event: MouseEvent) => void;
    }
    let { counts, selected, dates, folder, media, files, onfollow }: Props = $props();

    // How often an age such as "2 min ago" is worked out again.
    const STEP = 30_000;
    const icons: Record<NoteTarget["kind"], GlyphName> = {
        note: "note",
        artifact: "artifact",
        image: "image",
        video: "play",
        sound: "sound",
        pdf: "page",
        other: "page",
    };
    const facts = [
        { label: "Words", of: "words" },
        { label: "Characters", of: "characters" },
        { label: "Lines", of: "lines" },
    ] as const;

    let clock = $state(Date.now());
    // New dates count from the time at which they came.
    let now = $derived((void dates, new Date(Math.max(clock, Date.now()))));
    let known = $derived(dates === "failed" ? null : dates);

    onMount(() => {
        const timer = setInterval(() => (clock = Date.now()), STEP);
        return () => clearInterval(timer);
    });

    function number(value: number): string {
        return value.toLocaleString("en-GB");
    }

    // Only a `[[name]]` that is not there says which note to make.
    function leads(target: NoteTarget): boolean {
        return target.path !== null || (target.kind === "note" && target.raw.startsWith("[["));
    }
</script>

{#snippet targets(label: string, list: NoteTarget[], none: string)}
    <div class="group">
        <div class="head">
            <SectionLabel text={label} />
            {#if list.length}<span class="count">{list.length}</span>{/if}
        </div>
        {#each list as target (target.key)}
            <button
                type="button"
                class={["target", { missing: target.path === null }]}
                title={target.path ?? (folder === undefined ? "Not in this notebook" : "Not found")}
                aria-label={target.name}
                aria-disabled={!leads(target)}
                onclick={(event) => leads(target) && onfollow(target, event)}
            >
                <Glyph name={icons[target.kind]} color="currentColor" />
                <span class="name">{target.name}</span>
            </button>
        {:else}
            <p class="none">{none}</p>
        {/each}
    </div>
{/snippet}

<div class="info">
    <dl>
        {#if folder === undefined}
            <FactRow
                label="Created"
                value={NoteDatesText.created(dates, now)}
                detail={known?.created_ms != null
                    ? NoteDatesText.full(known.created_ms)
                    : undefined}
            />
            <FactRow
                label="Updated"
                value={NoteDatesText.updated(dates, now)}
                detail={known ? NoteDatesText.full(known.updated_ms) : undefined}
            />
        {:else}
            <div class="place">
                <FactRow label="Folder" value={folder} />
            </div>
        {/if}
        {#each facts as { label, of } (of)}
            <FactRow
                {label}
                value={number(counts[of])}
                part={selected ? number(selected[of]) : undefined}
            />
        {/each}
        <FactRow label="Reading time" value="{NoteCounts.minutes(counts.words)} min" />
    </dl>
    {@render targets("Media", media, "No media")}
    {@render targets("Linked notes and files", files, "No links")}
</div>

<style>
    .info {
        display: flex;
        flex-direction: column;
        gap: var(--size-20);
    }

    dl {
        display: flex;
        flex-direction: column;
        gap: var(--size-6);
        margin: 0;
    }

    /* A folder is long and has no spaces to break at. */
    .place :global(dd) {
        min-width: 0;
        overflow-wrap: anywhere;
    }

    .group {
        display: flex;
        flex-direction: column;
        gap: var(--size-2);
    }

    .head {
        display: flex;
        justify-content: space-between;
        padding-bottom: var(--size-4);
    }

    .count,
    .none {
        margin: 0;
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .none {
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .target {
        --glyph-size: var(--size-16);
        display: flex;
        align-items: center;
        gap: var(--size-9);
        min-height: var(--size-28);
        border-radius: var(--radius-control);
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .name {
        min-width: 0;
        overflow-wrap: anywhere;
    }

    .missing {
        color: var(--color-quiet);
    }

    .target[aria-disabled="true"] {
        cursor: default;
    }

    @media (hover: hover) {
        .target:hover:not([aria-disabled="true"]) {
            color: var(--color-ink);
        }
    }

    @media (pointer: coarse) {
        .target {
            min-height: var(--size-touch);
        }
    }

    @container folium (max-width: 559.98px) {
        .target {
            --glyph-size: var(--size-21);
            min-height: var(--size-touch);
            gap: var(--size-14);
            font-size: var(--type-16);
            line-height: var(--leading-24);
        }
    }
</style>
