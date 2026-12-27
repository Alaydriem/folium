<script lang="ts">
    import type { Link } from "../../js/bindings";
    import { SentenceText } from "../../js/app/graph/SentenceText";
    import type { SceneLine } from "../../js/app/graph/SceneLine";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";

    interface Props {
        line: SceneLine;
        // The name of a note, from its path.
        title: (path: string) => string;
        onopen: (path: string) => void;
        online?: (link: Link) => void;
        onclose: () => void;
    }
    let { line, title, onopen, online, onclose }: Props = $props();

    // Each sentence cut around its link, so that the link can be marked.
    let quotes = $derived(
        line.links.map((link) => {
            const { from_path, to_path, sentence, raw } = link;
            const at = raw ? sentence.indexOf(raw) : -1;
            const cut = at < 0 ? sentence.length : at;
            return {
                link,
                from: from_path,
                before: SentenceText.clean(sentence.slice(0, cut)),
                // The name of the note reads better than the text that makes the link.
                marked: at < 0 ? "" : to_path ? title(to_path) : raw,
                after: at < 0 ? "" : sentence.slice(at + raw.length),
            };
        }),
    );
</script>

<section class="card" aria-label="{title(line.a)} and {title(line.b)}">
    <div class="head">
        <Glyph name="link" />
        <h2>{title(line.a)} and {title(line.b)}</h2>
        <RoundButton aria-label="Close" onclick={onclose}>
            {#snippet icon()}<Glyph name="close" />{/snippet}
        </RoundButton>
    </div>
    {#each quotes as quote, index (index)}
        <button
            type="button"
            class="link"
            onclick={() => (online ? online(quote.link) : onopen(quote.from))}
        >
            <span class="sentence">“{quote.before}<b>{quote.marked}</b>{quote.after}”</span>
            <span class="from">
                From {title(quote.from)}. Click to {online ? "go to this line" : "open it"}.
            </span>
        </button>
    {/each}
</section>

<style>
    .card {
        --glyph-size: var(--size-17);
        display: flex;
        flex-direction: column;
        gap: var(--size-10);
        min-height: 0;
        padding: var(--size-22);
        overflow-y: auto;
        border-radius: var(--radius-card);
        background: var(--color-base);
        box-shadow: var(--shadow-pop);
    }

    .head {
        display: flex;
        align-items: center;
        gap: var(--size-8);
    }

    h2 {
        flex: 1;
        min-width: 0;
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-14);
        line-height: var(--leading-22);
        overflow-wrap: anywhere;
    }

    .link {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: var(--size-6);
        border-radius: var(--radius-row);
        overflow-wrap: anywhere;
    }

    .sentence {
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-22);
    }

    b {
        color: var(--color-accent);
    }

    .from {
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }
</style>
