<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import type { TreeEntry } from "../../js/bindings/TreeEntry";
    import { EntryLook } from "../look/parts/EntryLook";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import HiddenIdeas from "../shell/HiddenIdeas.svelte";
    import { ShellContext } from "../shell/ShellContext";
    import { PhoneInboxList } from "./PhoneInboxList";
    import { PhoneRowMenus } from "./PhoneRowMenus";

    // The most notes that are read for their first words.
    const MOST = 100;

    const services = ShellContext.use();
    const { repos } = services.repos;
    const { shown } = services.shown;
    const { trees } = services.tree;

    // With one notebook alone, its name says nothing.
    const several = $derived($repos.length > 1);
    // The ideas of each shown notebook, by day.
    const sections = $derived(
        $shown.flatMap((repo) =>
            PhoneInboxList.groups(
                $trees[repo.id]?.entries ?? [],
                repo.settings.inbox_folder,
                new Date(),
            ).map((group) => ({
                key: `${repo.id}\n${group.label}`,
                repoId: repo.id,
                label: several ? `${repo.name} \u00b7 ${group.label}` : group.label,
                entries: group.entries,
            })),
        ),
    );
    const folder = $derived($shown[0]?.settings.inbox_folder ?? "");

    $effect(() => {
        const wanted = $shown.filter((repo) => !repo.missing);
        untrack(() => {
            for (const repo of wanted) {
                if (!$trees[repo.id]) void services.tree.load(repo.id);
            }
        });
    });

    // One set of menus for each notebook.
    const made = new Map<string, PhoneRowMenus>();
    function menus(repoId: string): PhoneRowMenus {
        let kept = made.get(repoId);
        if (!kept) {
            kept = new PhoneRowMenus(
                services,
                () => repoId,
                (path) =>
                    sections
                        .filter((section) => section.repoId === repoId)
                        .flatMap((section) => section.entries)
                        .find((entry) => entry.path === path),
            );
            made.set(repoId, kept);
        }
        return kept;
    }

    // The first words of each note, by its path and the time of its last change.
    let words = $state.raw(new Map<string, string>());
    const asked = new Set<string>();
    let gone = false;
    onDestroy(() => (gone = true));

    function key(repoId: string, entry: TreeEntry): string {
        return `${repoId}\n${entry.path}\n${entry.modified_ms}`;
    }

    async function read(repoId: string, entry: TreeEntry, at: string): Promise<void> {
        let text = "";
        try {
            text = (await services.api.openDocument(repoId, entry.path)).text;
        } catch {
            // A note that cannot be read shows its name alone.
        }
        if (gone) return;
        const title = EntryLook.label(entry.name);
        words = new Map(words).set(at, PhoneInboxList.excerpt(text, title));
    }

    $effect(() => {
        // The notebooks take turns, so that one with many ideas leaves some for the others.
        const own = $shown.map((repo) =>
            sections
                .filter((section) => section.repoId === repo.id)
                .flatMap(({ repoId, entries }) => entries.map((entry) => ({ repoId, entry }))),
        );
        const longest = Math.max(0, ...own.map((list) => list.length));
        const listed = Array.from({ length: longest }, (_, at) =>
            own.flatMap((list) => list.slice(at, at + 1)),
        ).flat();
        for (const { repoId, entry } of listed.slice(0, MOST)) {
            const at = key(repoId, entry);
            if (asked.has(at)) continue;
            asked.add(at);
            untrack(() => void read(repoId, entry, at));
        }
    });

    function open(repoId: string, entry: TreeEntry): void {
        void services.tabs.open({ kind: "note", repoId, path: entry.path });
    }
</script>

<section class="inbox" aria-label="Inbox">
    <div class="top" {@attach services.drag?.bar}>
        <PhoneTop kind="home" title="Inbox">
            {#snippet end()}
                <RoundButton aria-label="Search" onclick={() => services.search()} />
            {/snippet}
        </PhoneTop>
    </div>
    <div class="content">
        {#each sections as section (section.key)}
            <RowGroup label={section.label}>
                {#each section.entries as entry (entry.path)}
                    <button
                        type="button"
                        class="idea"
                        {@attach menus(section.repoId).of(entry)}
                        onclick={() => open(section.repoId, entry)}
                        onkeydown={(event) => menus(section.repoId).key(event, entry)}
                    >
                        <span class="head">
                            <span class="title">{EntryLook.label(entry.name)}</span>
                            <span class="time">
                                {PhoneInboxList.time(entry.modified_ms, new Date())}
                            </span>
                        </span>
                        {#if words.get(key(section.repoId, entry))}
                            <span class="words">{words.get(key(section.repoId, entry))}</span>
                        {/if}
                    </button>
                {/each}
            </RowGroup>
        {:else}
            {#if $repos.length > 0 && $shown.length === 0}
                <p>All notebooks are hidden.</p>
                <PillButton
                    kind="quiet"
                    label="Show all"
                    onclick={() => void services.shown.showAll()}
                />
            {:else if several}
                <p>The Inbox has no ideas.</p>
            {:else}
                <p>{folder} has no notes yet.</p>
            {/if}
        {/each}
        <HiddenIdeas {services} />
    </div>
</section>

<style>
    .inbox {
        display: flex;
        flex-direction: column;
        height: 100%;
        background: var(--color-surface);
    }

    .top {
        flex: none;
        padding: 0 var(--inset-phone);
    }

    .content {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-20);
        min-height: 0;
        padding: var(--size-12) var(--inset-phone) var(--size-24);
        overflow-y: auto;
    }

    .idea {
        display: flex;
        flex: none;
        flex-direction: column;
        gap: var(--size-2);
        width: 100%;
        min-height: var(--size-touch);
        padding: var(--size-10) var(--size-13);
    }

    .idea:active {
        background: var(--color-hair);
    }

    .head {
        display: flex;
        align-items: baseline;
        gap: var(--size-10);
        min-width: 0;
    }

    .title {
        overflow: hidden;
        color: var(--color-ink);
        font-size: var(--type-15);
        font-weight: 700;
        line-height: var(--leading-22);
        white-space: nowrap;
        text-overflow: ellipsis;
    }

    .time {
        flex: none;
        color: var(--color-quiet);
        font-size: var(--type-12);
        line-height: var(--leading-18);
    }

    .words {
        display: -webkit-box;
        overflow: hidden;
        color: var(--color-soft);
        font-size: var(--type-13);
        line-height: var(--leading-20);
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        line-clamp: 2;
        overflow-wrap: anywhere;
    }

    p {
        margin: 0;
        padding: 0 var(--size-8);
        color: var(--color-quiet);
        font-size: var(--type-14);
    }
</style>
