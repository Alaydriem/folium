<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import { open } from "@tauri-apps/plugin-dialog";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import Switch from "../look/parts/Switch.svelte";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import AuthorStep from "./AuthorStep.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import CloneStatus from "./CloneStatus.svelte";
    import type { ShellServices } from "../shell/ShellServices";

    interface Props {
        services: ShellServices;
        onadded: (repoId: string) => void;
        // A clone that already runs, or failed, and that this form is to show.
        job?: string;
        // What a new form starts with.
        address?: string;
        token?: string;
    }
    let { services, onadded, job = "", address = "", token: secret = "" }: Props = $props();

    const id = $props.id();
    const clones = untrack(() => services.repos.clones);
    const jobs = clones.jobs;
    const shown = untrack(() => clones.find(job));

    let url = $state(shown?.url ?? untrack(() => address));
    let root = $state(shown?.root ?? "");
    let sync = $state(shown?.sync ?? true);
    let token = $state(untrack(() => secret));
    let running = $state("");
    let failure = $state(shown?.failure ?? "");
    const current = $derived($jobs.find((entry) => entry.id === running));
    let left = false;
    let unwatch: (() => void) | null = null;
    onDestroy(() => {
        left = true;
        unwatch?.();
    });

    if (shown) {
        if (shown.failure) clones.drop(shown.id);
        else void follow(shown.id, false);
    }

    // `started` is true for the form that began the clone, which tells of its end when no form
    // shows it.
    async function follow(clone: string, started: boolean): Promise<void> {
        running = clone;
        unwatch = clones.watch(clone);
        const outcome = await clones.result(clone);
        if (left) {
            if (!started || outcome.watched) return;
            if (outcome.repo) {
                onadded(outcome.repo.id);
                services.overlays.toast.show(`${outcome.repo.name} is cloned.`);
            } else if (outcome.failure) {
                services.overlays.toast.show("The clone failed.");
            }
            return;
        }
        unwatch();
        unwatch = null;
        running = "";
        // The row of a repo from a backup says how its download ended, so no form follows.
        if (!outcome.repo && shown?.waiting) {
            services.overlays.panel.close();
            return;
        }
        if (outcome.repo) {
            onadded(outcome.repo.id);
            services.overlays.panel.close();
        } else {
            // The form shows it, because a question over the panel would close the panel.
            failure = outcome.failure;
        }
    }

    async function choose(): Promise<void> {
        const picked = await open({ directory: true, multiple: false });
        if (picked) root = picked;
    }

    // The step for the name of git stands in the place of the form until the person leaves it.
    let naming = $state(false);
    let looking = false;

    async function clone(event: SubmitEvent): Promise<void> {
        event.preventDefault();
        if (running || looking || !url.trim()) return;
        failure = "";
        looking = true;
        const ask = sync && (await services.repos.author.needed());
        looking = false;
        if (ask) naming = true;
        else start();
    }

    function start(): void {
        naming = false;
        void follow(clones.start({ url: url.trim(), root: root.trim(), sync }, token), true);
    }
</script>

{#if naming}
    <AuthorStep setup={services.repos.author} ondone={start} />
{:else}
    <form onsubmit={clone}>
        {#if !current}
            <h2>Clone a notebook</h2>
        {/if}
        {#if failure}
            <div class="failure" role="alert">
                <Glyph name="alert" color="var(--color-clay)" />
                <p>{failure}</p>
            </div>
        {/if}
        {#if current}
            <div class="page">
                <div class="title">
                    <RoundButton aria-label="Back" onclick={() => services.overlays.panel.close()}>
                        {#snippet icon()}<Glyph name="back" />{/snippet}
                    </RoundButton>
                    <h2>Cloning</h2>
                </div>
                <CloneStatus job={current} />
                <p class="phone">You can leave this page. The clone goes on.</p>
                <p class="desk">You can close this. The clone goes on.</p>
                <div class="actions running">
                    <PillButton
                        kind="quiet"
                        label="Cancel"
                        disabled={current.canceling}
                        onclick={() => clones.cancel(current.id)}
                    />
                    <span class="desk">
                        <PillButton
                            kind="quiet"
                            label="Close"
                            onclick={() => services.overlays.panel.close()}
                        />
                    </span>
                </div>
            </div>
        {:else}
            <InputField
                kind="address"
                label="Address"
                placeholder="Address"
                bind:value={url}
                autofocus
            >
                {#snippet icon()}<Glyph name="link" />{/snippet}
            </InputField>
            {#if !services.platform.mobile}
                <div class="folder">
                    <div class="path">
                        <InputField
                            label="Folder"
                            placeholder="Folder (empty: Folium keeps it)"
                            bind:value={root}
                        >
                            {#snippet icon()}<Glyph name="folder" />{/snippet}
                        </InputField>
                    </div>
                    <PillButton kind="quiet" label="Choose" onclick={choose} />
                </div>
            {/if}
            <InputField
                type="password"
                label="Access token"
                placeholder="Access token (if needed)"
                bind:value={token}
                autocomplete="off"
            >
                {#snippet icon()}<Glyph name="lock" />{/snippet}
            </InputField>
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
            <div class="actions">
                <PillButton
                    kind="quiet"
                    label="Cancel"
                    onclick={() => services.overlays.panel.close()}
                />
                <PillButton
                    type="submit"
                    label={failure ? "Try again" : "Clone"}
                    disabled={!url.trim()}
                />
            </div>
        {/if}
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
        --glyph-size: var(--size-20);
        display: flex;
        align-items: flex-start;
        gap: var(--size-10);
        padding: var(--size-14) var(--size-16);
        border-radius: var(--radius-group);
        background: var(--color-group);
    }

    .page {
        display: flex;
        flex-direction: column;
        gap: var(--size-18);
    }

    .title,
    .phone {
        display: none;
    }

    .actions span.desk {
        display: contents;
    }

    /* The line of the switch brings the padding of a settings row. */
    .sync :global(.setting) {
        padding: 0;
    }

    .folder {
        display: flex;
        align-items: center;
        gap: var(--size-8);
    }

    .path {
        flex: 1;
        min-width: 0;
    }

    .actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--size-10);
    }

    @container folium (max-width: 559.98px) {
        form {
            padding-inline: var(--inset-phone);
        }

        .folder,
        .desk,
        .actions span.desk {
            display: none;
        }

        .title {
            display: flex;
            align-items: center;
            gap: var(--size-8);
        }

        .phone {
            display: block;
        }

        .running {
            justify-content: flex-start;
        }
    }
</style>
