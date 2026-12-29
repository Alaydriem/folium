<script lang="ts">
    import type { ArtifactItem } from "../../js/bindings";
    import Preview from "../look/parts/Preview.svelte";
    import { PictureCopy } from "./PictureCopy";
    import { StandIn } from "./StandIn";

    interface Props {
        item: ArtifactItem;
    }
    let { item }: Props = $props();

    let broken = $state<string | null>(null);
</script>

<span class={["picture", { page: item.kind === "Artifact" }]}>
    {#if item.preview && item.preview !== broken}
        <img
            class={{ copy: PictureCopy.of(item) }}
            src={item.preview}
            alt=""
            loading="lazy"
            onerror={() => (broken = item.preview)}
        />
    {:else if !item.waits}
        <Preview kind={StandIn.of(item)} />
    {/if}
</span>

<style>
    /* The part that holds the picture sets its height. */
    .picture {
        --preview-height: 100%;
        position: relative;
        display: block;
        flex: none;
        height: var(--picture-height, var(--height-card));
        overflow: hidden;
        border-radius: var(--preview-radius, var(--radius-card));
        background: var(--color-lift);
    }

    img {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        object-position: top;
    }

    img.copy {
        object-fit: contain;
        object-position: center;
    }

    /* The title of a page is at its left edge. */
    .page img {
        object-position: top left;
    }
</style>
