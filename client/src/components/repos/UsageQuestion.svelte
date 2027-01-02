<script lang="ts">
    import { onMount } from "svelte";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import { ShellContext } from "../shell/ShellContext";

    const { api } = ShellContext.use();

    // True while the saved settings hold no answer.
    let open = $state(false);
    let busy = $state(false);
    let failure = $state("");

    onMount(async () => {
        try {
            open = (await api.getAppSettings()).usage_data === null;
        } catch (error) {
            failure = String(error);
        }
    });

    async function answer(share: boolean): Promise<void> {
        failure = "";
        busy = true;
        try {
            const app = await api.getAppSettings();
            await api.setAppSettings({ ...app, usage_data: share });
            open = false;
        } catch (error) {
            failure = String(error);
        } finally {
            busy = false;
        }
    }
</script>

{#if open || failure}
    <div class="question">
        <RowGroup>
            {#if open}
                <SettingLine
                    title="Share anonymous usage data?"
                    text="Never your notes or their names."
                >
                    {#snippet end()}
                        <div class="answers">
                            <PillButton
                                kind="quiet"
                                on="lift"
                                label="No thanks"
                                disabled={busy}
                                onclick={() => void answer(false)}
                            />
                            <PillButton
                                label="Share"
                                disabled={busy}
                                onclick={() => void answer(true)}
                            />
                        </div>
                    {/snippet}
                </SettingLine>
            {/if}
            {#if failure}<p role="alert">{failure}</p>{/if}
        </RowGroup>
    </div>
{/if}

<style>
    .question {
        width: 100%;
        max-width: calc(var(--width-page) + var(--size-200));
    }

    .answers {
        display: flex;
        flex-wrap: wrap;
        gap: var(--size-12);
    }

    /* The buttons go under the words when there is no room beside them. */
    .question :global(.setting) {
        flex-wrap: wrap;
        row-gap: var(--size-12);
    }

    .question :global(.setting > .words) {
        min-width: var(--size-200);
    }

    p {
        margin: 0;
        padding: var(--size-14) var(--size-20);
        color: var(--color-clay);
        overflow-wrap: anywhere;
    }
</style>
