<script lang="ts">
    import type { GlyphName } from "../look/parts/GlyphName";
    import Glyph from "../look/parts/Glyph.svelte";
    import PillButton from "../look/parts/PillButton.svelte";

    interface Props {
        glyph: GlyphName;
        // A CSS color value made of a token.
        color: string;
        title: string;
        text: string;
        action: string;
        kind?: "main" | "quiet";
        onclick: () => void;
    }
    let { glyph, color, title, text, action, kind = "quiet", onclick }: Props = $props();
</script>

<section>
    <span class="mark"><Glyph name={glyph} {color} /></span>
    <h2>{title}</h2>
    <p>{text}</p>
    <div class="act">
        <PillButton {kind} label={action} {onclick} />
    </div>
</section>

<style>
    section {
        --glyph-size: var(--size-22);
        display: flex;
        flex: 1;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--size-8);
        min-width: 0;
        padding: var(--size-24);
        border-radius: var(--radius-card);
        background: var(--color-base);
    }

    h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-16);
        font-weight: 700;
    }

    p {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-14);
        line-height: var(--leading-22);
    }

    .act {
        display: flex;
        margin-top: auto;
        padding-top: var(--size-16);
    }

    /* On a phone the icon stands beside the words and the button has the whole width. */
    @container folium (max-width: 559.98px) {
        section {
            display: grid;
            grid-template-columns: auto minmax(0, 1fr);
            column-gap: var(--size-14);
            padding: var(--size-18);
        }

        h2,
        p {
            grid-column: 2;
        }

        .mark {
            grid-row: 1 / span 2;
        }

        .act {
            grid-column: 1 / -1;
            flex-direction: column;
        }
    }
</style>
