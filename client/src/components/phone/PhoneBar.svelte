<script lang="ts">
    import { readable } from "svelte/store";
    import { NoteChangeManager } from "../../js/app/editor/NoteChangeManager";
    import { OutsideFile } from "../../js/app/outside/OutsideFile";
    import { LayoutResets } from "../../js/app/graph/LayoutResets";
    import { NoteGraphRequests } from "../../js/app/graph/NoteGraphRequests";
    import PhoneTop from "../look/panels/PhoneTop.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import RoundButton from "../look/parts/RoundButton.svelte";
    import { ShellContext } from "../shell/ShellContext";
    import { TabLook } from "../shell/TabLook";
    import type { TabTarget } from "../shell/TabTarget";
    import { PhoneContext } from "./PhoneContext";
    import { PhoneMenus } from "./PhoneMenus";

    interface Props {
        target: TabTarget;
    }
    let { target }: Props = $props();

    const services = ShellContext.use();
    const phone = PhoneContext.find()!;
    const menus = new PhoneMenus(services);
    const { repos } = services.repos;
    const { reading } = phone;
    const reset = LayoutResets.shared.offered;

    const note = $derived(target.kind === "note");
    const { change: offered } = phone;
    const changed = $derived(
        note && $offered?.key === NoteGraphRequests.key(target.repoId, target.path ?? "")
            ? $offered
            : null,
    );
    const mark = $derived(changed?.manager.change ?? readable(null));
    const showing = $derived(changed?.manager.showing ?? readable(false));
    // Code, an artifact, a picture, a set, the History of a note and a change of a sync have the
    // bar of their screen.
    const bare = $derived(
        ["code", "artifact", "image", "set", "versions", "change"].includes(target.kind),
    );
    const read = $derived(
        note && $reading?.key === NoteGraphRequests.key(target.repoId, target.path ?? "")
            ? $reading
            : null,
    );
    const title = $derived.by(() => {
        if (note) return TabLook.name(target.path ?? "");
        if (target.kind === "sync") return "Sync";
        if (target.kind === "setup") return "Set up sync";
        if (target.kind === "history") return "Sync history";
        return target.kind === "repos" ? "Settings" : "";
    });
    // A note at the top of its repo shows the name of the repo.
    const folder = $derived(
        note
            ? TabLook.folders(target.path ?? "") ||
                  ($repos.find((repo) => repo.id === target.repoId)?.name ?? "")
            : "",
    );
    const main = $derived(target.kind === "library" || target.kind === "graph");

    function headings(): void {
        // A field that keeps the focus would keep the keyboard over the sheet.
        (document.activeElement as HTMLElement | null)?.blur();
        phone.showHeadings(target.repoId, target.path ?? "");
    }

    const outside = $derived(OutsideFile.is(target.repoId));
    // A file in no notebook can have nothing to offer, and then there is no button.
    const offers = $derived(!outside || menus.entry(target.repoId, noteEntry()).length > 0);

    function noteEntry() {
        const path = target.path ?? "";
        return {
            path,
            name: path.slice(path.lastIndexOf("/") + 1),
            kind: "Note" as const,
            modified_ms: 0,
            note_count: 0,
            ignored: false,
        };
    }

    function more(event: MouseEvent): void {
        const path = target.path ?? "";
        const entry = noteEntry();
        // "Copy link" reads the names of the repo.
        if (!outside) void services.tree.load(target.repoId);
        services.overlays.contextMenu.open(
            event,
            TabLook.name(path),
            menus.entry(target.repoId, entry),
            { detail: TabLook.folders(path), kind: "note" },
        );
    }
</script>

{#snippet end()}
    {#if main}
        {#if target.kind === "graph" && $reset}
            <RoundButton aria-label="Reset layout" onclick={$reset}>
                {#snippet icon()}<Glyph name="sync" color="currentColor" />{/snippet}
            </RoundButton>
        {/if}
        <RoundButton aria-label="Search" onclick={() => services.search()} />
    {:else if note}
        {#if $mark}
            <RoundButton aria-label="What changed" title="What changed" onclick={changed?.show}>
                {#snippet icon()}<Glyph name="clock" color="var(--color-accent)" />{/snippet}
            </RoundButton>
        {/if}
        <RoundButton
            aria-label="Note details"
            onclick={() => phone.showRelations(target.repoId, target.path ?? "")}
        >
            {#snippet icon()}<Glyph name="info" color="currentColor" />{/snippet}
        </RoundButton>
        {#if offers}
            <RoundButton aria-label="More" aria-haspopup="menu" onclick={more}>
                {#snippet icon()}<Glyph name="more" color="currentColor" />{/snippet}
            </RoundButton>
        {/if}
    {/if}
{/snippet}

{#if !bare}
    <div class="bar" {@attach services.drag?.bar}>
        {#if main}
            <PhoneTop kind="home" title={target.kind === "graph" ? "Graph" : "Artifacts"} {end} />
        {:else if $showing && $mark}
            <PhoneTop
                title="What changed"
                line={NoteChangeManager.line($mark.at_ms, Date.now())}
                onback={() => void phone.back()}
            />
        {:else}
            <PhoneTop
                {title}
                line={read?.heading || folder}
                cut={read?.heading ? "end" : "start"}
                onback={() => void phone.back()}
                onheadings={read?.headings ? headings : undefined}
                {end}
            />
        {/if}
        {#if note && !$showing}
            <div class="progress" aria-hidden="true" data-part={read?.part ?? 0}>
                <div style:width="{(read?.part ?? 0) * 100}%"></div>
            </div>
        {/if}
    </div>
{/if}

<style>
    .bar {
        position: relative;
        display: flex;
        flex: none;
        padding: 0 var(--inset-phone);
        background: var(--color-surface);
    }

    .progress {
        position: absolute;
        right: 0;
        bottom: 0;
        left: 0;
        height: var(--size-3);
        background: var(--color-hair);
    }

    .progress div {
        height: 100%;
        background: var(--color-accent);
    }
</style>
