<script lang="ts">
    import type { WaitingRepo } from "../../js/bindings/WaitingRepo";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import ProgressBar from "../look/parts/ProgressBar.svelte";
    import RepoSign from "../look/parts/RepoSign.svelte";
    import type { ShellServices } from "../shell/ShellServices";
    import { CloneText } from "./CloneText";
    import { RepoDye } from "./RepoDye";

    interface Props {
        services: ShellServices;
        repo: WaitingRepo;
        // Shows the steps of the download that runs.
        onlook: (jobId: string) => void;
    }
    let { services, repo, onlook }: Props = $props();

    const id = $props.id();
    const jobs = $derived(services.repos.clones.jobs);
    const job = $derived($jobs.find((entry) => entry.waiting === repo.id));
    const stored = $derived(services.repos.repos);
    const finished = $derived($stored.some((entry) => entry.id === repo.id));
    const branches = $derived(services.repos.waiting.missing);
    const gone = $derived($branches[repo.id]);
    const running = $derived(job && !job.failure ? job : undefined);
    let opened = $state(false);
    const open = $derived(!running && (opened || Boolean(job?.failure)));
    let token = $state("");

    function download(event: SubmitEvent): void {
        event.preventDefault();
        const typed = token;
        token = "";
        opened = false;
        services.repos.waiting.download(repo, typed);
    }

    async function remove(): Promise<void> {
        const yes = await services.overlays.confirm.ask({
            title: `Remove ${repo.name} from the list?`,
            body: "The notebook and its server stay as they are.",
            action: "Remove",
            danger: true,
        });
        if (yes) await services.repos.waiting.remove(repo.id);
    }
</script>

{#snippet mark()}
    <RepoSign color={RepoDye.of(repo)} icon={RepoDye.shownIcon(repo)} />
{/snippet}

<li aria-labelledby="{id}-name">
    {#if finished}
        <div class="line">
            {@render mark()}
            <span class="words">
                <span class="name" id="{id}-name">{repo.name}</span>
                <span class="detail">On this phone</span>
                {#if gone}<span class="detail">{CloneText.gone(gone)}</span>{/if}
            </span>
        </div>
    {:else if running}
        <button type="button" class="line running" onclick={() => onlook(running.id)}>
            {@render mark()}
            <span class="words">
                <span class="name" id="{id}-name">{repo.name}</span>
                <span class="detail">{CloneText.row(running)}</span>
                <span class="bar">
                    <ProgressBar
                        label="Downloading {repo.name}"
                        done={running.progress?.done ?? 0}
                        total={running.progress?.total ?? 0}
                    />
                </span>
            </span>
            <span class="chevron" aria-hidden="true"><Glyph name="right" /></span>
        </button>
    {:else if open}
        <form class="open" onsubmit={download}>
            <div class="head">
                {@render mark()}
                <span class="words">
                    <span class="name" id="{id}-name">{repo.name}</span>
                    <span class="detail">{CloneText.short(repo.address)}</span>
                </span>
            </div>
            {#if job?.failure}<p class="failure" role="alert">{job.failure}</p>{/if}
            <InputField
                type="password"
                label="Access token"
                placeholder="Access token (if needed)"
                autocomplete="off"
                bind:value={token}
            >
                {#snippet icon()}<Glyph name="lock" />{/snippet}
            </InputField>
            <div class="actions">
                <button type="button" class="remove" onclick={remove}>Remove from the list</button>
                <PillButton type="submit" label="Download" />
            </div>
        </form>
    {:else}
        <div class="line">
            {@render mark()}
            <span class="words">
                <span class="name" id="{id}-name">{repo.name}</span>
                <span class="detail">Not on this phone yet</span>
            </span>
            <PillButton kind="quiet" label="Download" onclick={() => (opened = true)} />
        </div>
    {/if}
</li>

<style>
    li {
        border-radius: var(--radius-group);
        background: var(--color-group);
    }

    .line,
    .head {
        display: flex;
        align-items: center;
        gap: var(--size-13);
        min-width: 0;
    }

    .line {
        width: 100%;
        padding: var(--size-16);
    }

    .running {
        border-radius: var(--radius-group);
        text-align: left;
    }

    .open {
        display: flex;
        flex-direction: column;
        gap: var(--size-16);
        padding: var(--size-16);
    }

    .words {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-4);
        min-width: 0;
    }

    .name {
        overflow-wrap: anywhere;
        color: var(--color-ink);
        font-size: var(--type-16);
        font-weight: 700;
        line-height: var(--leading-22);
    }

    .detail {
        overflow-wrap: anywhere;
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--size-19);
    }

    .bar {
        display: block;
    }

    .bar :global(.bar) {
        height: var(--size-5);
    }

    .chevron {
        --glyph-size: var(--size-16);
        display: flex;
        flex: none;
        color: var(--color-soft);
    }

    .failure {
        margin: 0;
        color: var(--color-clay);
        font-size: var(--type-13);
        overflow-wrap: anywhere;
    }

    .actions {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: var(--size-8);
    }

    .remove {
        min-height: var(--size-touch);
        color: var(--color-clay);
        font-size: var(--type-14);
    }

    @media (hover: hover) {
        .running:hover {
            background: var(--color-lift);
        }
    }
</style>
