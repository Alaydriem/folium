<script lang="ts">
    import { RelativeAge } from "../look/parts/RelativeAge";
    import AskCard from "../look/groups/AskCard.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RepoSign from "../look/parts/RepoSign.svelte";
    import { RepoDye } from "../repos/RepoDye";
    import type { LinkAnswer } from "../../js/bindings/LinkAnswer";
    import type { LinkPlace } from "../../js/bindings/LinkPlace";
    import type { Repo } from "../../js/bindings/Repo";

    interface Props {
        question: Extract<LinkAnswer, { kind: "Several" }>;
        repos: Repo[];
        onchoose: (place: LinkPlace) => void;
        oncancel: () => void;
    }
    let { question, repos, onchoose, oncancel }: Props = $props();

    // With no notebook name the places are notes of one name, maybe two in one notebook.
    const notes = $derived(question.notebook === "");
    const text = $derived(
        notes
            ? `${question.places.length} notes have the name ${question.name}.`
            : `${question.places.length} notebooks have this name, and ` +
                  `${question.places.length === 2 ? "both" : "all"} have ${question.name}.`,
    );

    function changed(ms: number): string {
        const now = new Date();
        if (new Date(ms).toDateString() === now.toDateString()) return "changed today";
        return `changed ${RelativeAge.short(ms, now).replace(/^Y/, "y")}`;
    }

    // The arrows go around the rows. Enter presses the row, as for any button.
    function keys(event: KeyboardEvent): void {
        const step = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
        if (!step) return;
        const row = event.currentTarget as HTMLButtonElement;
        const rows = [...row.parentElement!.querySelectorAll("button")];
        const at = rows.indexOf(row);
        rows[(at + step + rows.length) % rows.length]?.focus();
        event.preventDefault();
    }
</script>

<div class="notebook-question">
    <div class="handle" aria-hidden="true"></div>
    <AskCard title="Which {question.notebook || 'note'}?" {text} role="none">
        <div class="rows">
            {#each question.places as place (`${place.repo_id}\n${place.path}`)}
                {const repo = $derived(repos.find((entry) => entry.id === place.repo_id))}
                <button type="button" class="row" onclick={() => onchoose(place)} onkeydown={keys}>
                    <span class="sign">
                        <RepoSign
                            color={RepoDye.of(repo?.settings)}
                            icon={repo ? RepoDye.shownIcon(repo.settings) : null}
                        />
                    </span>
                    <span class="name">
                        {#if notes}
                            {repo?.name} / {place.path.replace(/\.md$/i, "")}
                        {:else}
                            {repo?.name ?? question.notebook}
                        {/if}
                    </span>
                    <span class="when">{changed(place.modified_ms)}</span>
                </button>
            {/each}
        </div>
        {#snippet actions()}
            <PillButton kind="quiet" label="Cancel" onclick={oncancel} />
        {/snippet}
    </AskCard>
</div>

<style>
    .notebook-question {
        position: relative;
        display: flex;
        justify-content: center;
        max-width: 100%;
    }

    /* The phone closes its sheet by a press outside or by Back, as the handle suggests. */
    .handle {
        display: none;
    }

    .rows {
        display: flex;
        flex-direction: column;
        gap: var(--size-10);
    }

    .row {
        display: flex;
        align-items: center;
        gap: var(--size-14);
        min-height: var(--size-touch);
        padding: 0 var(--size-18);
        border-radius: var(--radius-control);
        text-align: left;
    }

    .row:focus-visible {
        background: var(--color-hair);
    }

    .sign {
        --mark-size: var(--size-19);
        display: flex;
        flex: none;
    }

    .name {
        flex: 1;
        min-width: 0;
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-16);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .when {
        flex: none;
        color: var(--color-soft);
        font-size: var(--type-14);
    }

    @media (hover: hover) {
        .row:hover {
            background: var(--color-hair);
        }
    }

    @container folium (max-width: 559.98px) {
        .notebook-question {
            width: 100%;
        }

        .notebook-question :global(.ask) {
            background: var(--color-lift);
        }

        .notebook-question :global(.actions) {
            display: none;
        }

        .handle {
            position: absolute;
            top: var(--size-10);
            display: block;
            width: var(--size-40);
            height: var(--size-4);
            border-radius: var(--radius-line);
            background: var(--color-quiet);
        }

        .row {
            padding: 0 var(--size-7);
        }
    }
</style>
