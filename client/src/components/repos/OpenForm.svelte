<script lang="ts">
    import type { FolderCheck } from "../../js/bindings";
    import Switch from "../look/parts/Switch.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import type { ShellServices } from "../shell/ShellServices";
    import AuthorStep from "./AuthorStep.svelte";

    interface Props {
        services: ShellServices;
        // The folder that the person picked, and what was found there.
        root: string;
        check: FolderCheck;
        onadded: (repoId: string) => void;
    }
    let { services, root, check, onadded }: Props = $props();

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

    async function use(): Promise<void> {
        if (adding) return;
        adding = true;
        await add();
    }

    async function add(): Promise<void> {
        naming = false;
        failure = "";
        try {
            const request = check.git
                ? { kind: "Open" as const, root, sync, make: false }
                : { kind: "Open" as const, root, sync: false, make: true };
            const repo = await services.repos.add(request);
            onadded(repo.id);
            services.overlays.panel.close();
        } catch (error) {
            failure = String(error);
            adding = false;
        }
    }
</script>

{#snippet cancel()}
    <PillButton kind="quiet" label="Cancel" onclick={() => services.overlays.panel.close()} />
{/snippet}

{#if naming}
    <AuthorStep setup={services.repos.author} ondone={add} />
{:else if !check.git && check.inside}
    <form onsubmit={(event) => event.preventDefault()}>
        <h2>Open a folder</h2>
        <p>{root}</p>
        <p>This folder is part of a larger git folder. Open that folder instead.</p>
        <div class="actions">{@render cancel()}</div>
    </form>
{:else if !check.git}
    <form
        onsubmit={(event) => {
            event.preventDefault();
            void use();
        }}
    >
        <h2>This folder has no history yet.</h2>
        <p>{root}</p>
        <p>
            Folium adds a hidden folder named .git and keeps versions there. It changes none of your
            files.
        </p>
        {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
        <div class="actions">
            {@render cancel()}
            <PillButton type="submit" label="Use this folder" disabled={adding} />
        </div>
    </form>
{:else}
    <form onsubmit={confirm}>
        <h2>Open a folder</h2>
        <p>{root}</p>
        <div class="sync">
            <SettingLine
                id="{id}-sync"
                title="Keep this notebook in sync"
                text="Folium sends and receives every changed file in this notebook."
            >
                {#snippet end()}
                    <Switch
                        label="Keep this notebook in sync"
                        on={sync}
                        aria-describedby="{id}-sync-text"
                        onchange={(on) => (sync = on)}
                    />
                {/snippet}
            </SettingLine>
        </div>
        {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
        <div class="actions">
            {@render cancel()}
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
