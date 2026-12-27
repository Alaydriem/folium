<script lang="ts">
    import { onDestroy, untrack } from "svelte";
    import type { TreeEntry } from "../../js/bindings/TreeEntry";
    import { EntryLook } from "../look/parts/EntryLook";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { ShellContext } from "../shell/ShellContext";
    import { PhoneInboxList } from "./PhoneInboxList";
    import { PhoneRowMenus } from "./PhoneRowMenus";

    // The most notes that are read for their first words.
    const MOST = 100;

    const services = ShellContext.use();
    const { repos, current } = services.repos;
    const { trees } = services.tree;

    const repo = $derived($repos.find((entry) => entry.id === $current));
    const folder = $derived(repo?.settings.inbox_folder ?? "");
    const groups = $derived(
        repo ? PhoneInboxList.groups($trees[repo.id]?.entries ?? [], folder, new Date()) : [],
    );
    const menus = new PhoneRowMenus(
        services,
        () => repo?.id ?? "",
        (path) => groups.flatMap((group) => group.entries).find((entry) => entry.path === path),
    );

    // The first words of each note, by its path and the time of its last change.
    let words = $state.raw(new Map<string, string>());
    const asked = new Set<string>();
    let gone = false;
    onDestroy(() => (gone = true));

    function key(entry: TreeEntry): string {
        return `${repo?.id}\n${entry.path}\n${entry.modified_ms}`;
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
        const repoId = repo?.id;
        if (!repoId) return;
        for (const entry of groups.flatMap((group) => group.entries).slice(0, MOST)) {
            const at = key(entry);
            if (asked.has(at)) continue;
            asked.add(at);
            untrack(() => void read(repoId, entry, at));
        }
    });

    function open(entry: TreeEntry): void {
        void services.tabs.open({ kind: "note", repoId: repo!.id, path: entry.path });
    }
</script>

<section class="inbox" aria-label="Inbox">
    <div class="top">
        <PhoneTop kind="home" title="Inbox">
            {#snippet end()}
                <RoundButton aria-label="Search" onclick={() => services.search()} />
            {/snippet}
        </PhoneTop>
    </div>
    <div class="content">
        {#each groups as group (group.label)}
            <RowGroup label={group.label}>
                {#each group.entries as entry (entry.path)}
                    <button
                        type="button"
                        class="idea"
                        {@attach menus.of(entry)}
                        onclick={() => open(entry)}
                        onkeydown={(event) => menus.key(event, entry)}
                    >
                        <span class="head">
                            <span class="title">{EntryLook.label(entry.name)}</span>
                            <span class="time">
                                {PhoneInboxList.time(entry.modified_ms, new Date())}
                            </span>
                        </span>
                        {#if words.get(key(entry))}
                            <span class="words">{words.get(key(entry))}</span>
                        {/if}
                    </button>
                {/each}
            </RowGroup>
        {:else}
            <p>{folder} has no notes yet.</p>
        {/each}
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
        padding: 0 var(--size-18);
    }

    .content {
        display: flex;
        flex: 1;
        flex-direction: column;
        gap: var(--size-20);
        min-height: 0;
        padding: var(--size-12) var(--size-18) var(--size-24);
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
