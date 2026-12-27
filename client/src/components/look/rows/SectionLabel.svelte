<script lang="ts">
    interface Props {
        text?: string;
        // Lines the label up with the text of the rows below it.
        inset?: boolean;
    }
    let { text = "Linked from", inset = false }: Props = $props();
</script>

<div class={["section", { inset }]}>{text}</div>

<style>
    .section {
        flex: none;
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
        white-space: nowrap;
    }

    .inset {
        padding-left: var(--size-9);
    }
</style>
