<script lang="ts">
    interface Props {
        // A CSS color value made of a token.
        color?: string;
    }
    let { color = "var(--color-leaf)" }: Props = $props();
</script>

<span class="dot" aria-hidden="true" style:background={color}></span>

<style>
    .dot {
        display: block;
        flex: none;
        width: var(--dot-size, var(--size-8));
        height: var(--dot-size, var(--size-8));
        border-radius: var(--radius-round);
    }
</style>
