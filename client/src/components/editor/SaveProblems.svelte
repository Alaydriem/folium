<script lang="ts">
    interface Props {
        what: "note" | "file";
        failed: boolean;
        // Why the text can only be read.
        readOnly: string | null;
        unsaved: boolean;
        // The file was gone from the disk, and the save of its edits made it again.
        restored: boolean;
    }
    let { what, failed, readOnly, unsaved, restored }: Props = $props();
</script>

{#if failed}
    <p class="problem" role="alert">This {what} did not open.</p>
{/if}
{#if readOnly}
    <p class="problem">{readOnly}</p>
{/if}
{#if unsaved}
    <p class="problem unsaved" role="alert">This {what} was not saved.</p>
{/if}
{#if restored}
    <p class="problem" role="status">
        This {what} was deleted or moved away. It is back, because you typed in it.
    </p>
{/if}

<style>
    .problem {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-14);
    }

    .unsaved {
        color: var(--color-sun);
    }
</style>
