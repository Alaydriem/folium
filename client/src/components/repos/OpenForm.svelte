<script lang="ts">
    import Switch from "../look/parts/Switch.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import type { ShellServices } from "../shell/ShellServices";
    import AuthorStep from "./AuthorStep.svelte";

    interface Props {
        services: ShellServices;
        // A folder with a remote, which the person picked.
        root: string;
        onadded: (repoId: string) => void;
    }
    let { services, root, onadded }: Props = $props();

    const id = $props.id();
    let sync = $state(true);
    let naming = $state(false);
    let adding = $state(false);
    let failure = $state("");

    async function confirm(event: SubmitEvent): Promise<void> {
        event.preventDefault();
        if (adding) return;
        adding = true;
        if (sync && (await services.repos.author.needed())) naming = true;
        else await add();
    }

    async function add(): Promise<void> {
        naming = false;
        failure = "";
        try {
            const repo = await services.repos.add({ kind: "Open", root, sync });
            onadded(repo.id);
            services.overlays.panel.close();
        } catch (error) {
            failure = String(error);
            adding = false;
        }
    }
</script>

{#if naming}
    <AuthorStep setup={services.repos.author} ondone={add} />
{:else}
    <form onsubmit={confirm}>
        <h2>Open a folder</h2>
        <p>{root}</p>
        <div class="sync">
            <SettingLine
                id="{id}-sync"
                title="Keep this repo in sync"
                text="Folium commits and pushes every changed file in this repo."
            >
                {#snippet end()}
                    <Switch
                        label="Keep this repo in sync"
                        on={sync}
                        aria-describedby="{id}-sync-text"
                        onchange={(on) => (sync = on)}
                    />
                {/snippet}
            </SettingLine>
        </div>
        {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
        <div class="actions">
            <PillButton
                kind="quiet"
                label="Cancel"
                onclick={() => services.overlays.panel.close()}
            />
            <PillButton type="submit" label="Add" disabled={adding} />
        </div>
    </form>
{/if}

<style>
    form {
        display: flex;
        flex-direction: column;
        gap: var(--size-12);
        padding: var(--size-20);
    }

    h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-19);
        font-weight: 700;
    }

    p {
        margin: 0;
        color: var(--color-soft);
        overflow-wrap: anywhere;
    }

    .failure {
        color: var(--color-clay);
    }

    .sync :global(.setting) {
        padding: 0;
    }

    .actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--size-10);
    }
</style>
