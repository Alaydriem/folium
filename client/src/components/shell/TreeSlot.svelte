<script lang="ts">
    import { untrack, type ComponentProps } from "svelte";
    import type { Attachment } from "svelte/attachments";
    import Glyph from "../look/parts/Glyph.svelte";
    import FileRow from "../look/rows/FileRow.svelte";
    import type { RowMark } from "./RowMark";

    interface Props extends Omit<ComponentProps<typeof FileRow>, "icon"> {
        menu: Attachment<HTMLElement>;
        // Null for a row with no icon.
        mark?: RowMark | null;
    }
    let { menu, mark = null, ...row }: Props = $props();

    // Taken once. An attachment that is read again is set up again, which closes its menu.
    const attach = untrack(() => menu);
</script>

{#snippet icon()}
    {#if mark}<Glyph name={mark.glyph} color={mark.color} />{/if}
{/snippet}

<FileRow {...row} icon={mark ? icon : undefined} {@attach attach} />
