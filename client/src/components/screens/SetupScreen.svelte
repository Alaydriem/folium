<script lang="ts">
    import { untrack } from "svelte";
    import { readable } from "svelte/store";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RepoTile from "../look/parts/RepoTile.svelte";
    import SectionLabel from "../look/rows/SectionLabel.svelte";
    import { PhoneContext } from "../phone/PhoneContext";
    import CloneForm from "../repos/CloneForm.svelte";
    import { CloneText } from "../repos/CloneText";
    import { RepoDye } from "../repos/RepoDye";
    import { SyncLook } from "../look/parts/SyncLook";
    import { ShellContext } from "../shell/ShellContext";
    import SetupSteps from "../sync/SetupSteps.svelte";
    import { SetupText } from "../sync/SetupText";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        shown?: boolean;
    }
    let { repoId, active, shown: onScreen = active }: Props = $props();

    const services = ShellContext.use();
    const phone = PhoneContext.find();
    const repo = untrack(() => repoId);
    const { repos, paused, sync } = services.repos;
    const setups = services.repos.setups;
    const { jobs } = setups;
    const mobile = services.platform.mobile;
    const small = phone?.small ?? readable(false);
    const places = phone?.state ?? readable(null);

    const notebook = $derived($repos.find((entry) => entry.id === repo));
    const job = $derived($jobs[repo]);
    const running = $derived(!!job && !job.outcome);
    const outcome = $derived(job?.outcome);
    // A phone covers the screen of a tab without leaving the tab.
    const seen = $derived.by(() => {
        if (!onScreen) return false;
        const top = $places?.place;
        if (!$small || !top) return true;
        return top.view === "screen" && top.target.kind === "setup" && top.target.repoId === repo;
    });

    let address = $state(untrack(() => job?.address ?? ""));
    // Stays in this page only, for another try and for a clone.
    let token = $state("");
    let notice = $state("");
    let asking = $state(false);
    // Whether the notebook has an address. Null until it was read.
    let linked = $state<boolean | null>(null);
    const connected = $derived(!job && linked === true);
    const now = $derived($sync[repo]);
    const said = $derived.by(() => {
        const synced = now?.kind === "Idle" && now.at_ms !== null && !now.local;
        if (!synced) return now ? new SyncLook(now, Date.now()).label : "";
        return $paused ? "Sync is off on this device" : SetupText.IN_SYNC;
    });

    const keyed = $derived(SetupText.ssh(address));
    const blocked = $derived(mobile && keyed);
    const complete = $derived(
        !!address.trim() && !blocked && (!SetupText.web(address) || !!token.trim()),
    );
    const fault = $derived(
        notice
            ? { title: notice, line: "" }
            : outcome?.kind === "Failed"
              ? SetupText.fault(outcome.failure)
              : null,
    );
    const occupied = $derived(outcome?.kind === "Failed" && outcome.failure.kind === "Occupied");
    const ended = $derived(outcome?.kind === "Done" || outcome?.kind === "SendsLater");

    // What a sync asks of the person, when that is why the rest was not sent.
    const asks = $derived(
        outcome?.kind === "SendsLater" && now?.kind === "NeedsYou"
            ? new SyncLook(now, Date.now()).label
            : "",
    );

    // A token that is typed does not stay in a page that is not seen, nor after it was used.
    $effect(() => {
        if (!seen || ended || outcome?.kind === "Stopped") token = "";
    });

    // A secret can be a part of the address too.
    $effect(() => {
        if (seen) return;
        untrack(() => {
            const kept = SetupText.kept(address);
            if (kept !== address.trim()) address = kept;
        });
    });

    // Only the page that saw the setup end goes on. One that is opened later says how it ended.
    let watched = false;
    $effect(() => {
        const [now, here] = [outcome, seen && active];
        const waits = running;
        untrack(() => {
            if (waits) watched = here;
            else if (watched && here && now?.kind === "Done" && !job?.canceling) {
                watched = false;
                void leave();
            }
        });
    });

    // With no setup to tell of, the page says whether there is anything to set up.
    $effect(() => {
        if (job) linked = null;
        else if (onScreen) {
            // Read again when the side comes into use: the other side can change the address.
            void active;
            untrack(() => {
                void services.repos.address(repo).then(
                    (found) => (linked = !!found),
                    () => (linked = false),
                );
            });
        }
    });

    // A tab that holds other places too keeps them, with the settings where the setup was.
    async function leave(): Promise<void> {
        if ($small && phone) return phone.files();
        const tab = services.tabs.activeTab();
        if (!tab) return;
        if (tab.history.every((at) => at.kind === "setup" && at.repoId === repo)) {
            await services.openSettings(repo);
            await services.tabs.close(tab.id);
        } else {
            const there = await services.tabs.exchange(tab.id, { kind: "repos", repoId: "" });
            if (there) services.settingsPage.set({ repoId: repo });
        }
    }

    async function connect(event: SubmitEvent): Promise<void> {
        event.preventDefault();
        if (!complete || $paused || asking || running) return;
        const [typed, secret] = [address.trim(), keyed ? "" : token.trim()];
        notice = "";
        asking = true;
        const named = await services.repos.author.require();
        asking = false;
        if (!named) {
            notice = SetupText.NO_NAME;
            return;
        }
        await setups.start(repo, typed, secret);
    }

    function clone(): void {
        services.overlays.panel.open({
            label: "Clone a notebook",
            content: cloneForm,
            width: "var(--width-clone)",
            page: true,
        });
    }
</script>

{#snippet cloneForm()}
    <CloneForm
        {services}
        address={address.trim()}
        {token}
        onadded={(id) => void services.openSettings(id)}
    />
{/snippet}

<div class="setup">
    <div class="column">
        <h1>{SetupText.TITLE}</h1>
        {#if running && job && notebook}
            <div class="head">
                <RepoTile
                    color={RepoDye.of(notebook.settings)}
                    icon={RepoDye.icon(notebook.settings)}
                />
                <div class="words">
                    <p class="name">{notebook.name}</p>
                    <p class="address">{CloneText.short(job.address)}</p>
                </div>
            </div>
            <SetupSteps
                phase={job.phase}
                done={job.done}
                total={job.total}
                keyed={SetupText.ssh(job.address)}
            />
            <p>You can leave this page. It goes on.</p>
            <div class="actions">
                <PillButton
                    kind="quiet"
                    label="Cancel"
                    disabled={job.canceling}
                    onclick={() => void setups.cancel(repo)}
                />
            </div>
        {:else if ended}
            {#if outcome?.kind === "Done"}
                <h2>{SetupText.IN_SYNC}</h2>
            {:else}
                <p>{asks || SetupText.SENDS_LATER}</p>
            {/if}
            <div class="actions">
                {#if asks}
                    <PillButton
                        label="Open the Sync page"
                        onclick={() => void services.tabs.reveal({ kind: "sync", repoId: repo })}
                    />
                {/if}
                <PillButton label="Notebook settings" onclick={() => services.openSettings(repo)} />
            </div>
        {:else if connected}
            {#if said}<h2>{said}</h2>{/if}
            <div class="actions">
                <PillButton label="Notebook settings" onclick={() => services.openSettings(repo)} />
            </div>
        {:else if job || linked === false}
            <form onsubmit={connect}>
                {#if fault}
                    <div class="box" role="alert">
                        <Glyph name="alert" color="var(--color-clay)" />
                        <div class="words">
                            <p class="title">{fault.title}</p>
                            {#if fault.line}<p>{fault.line}</p>{/if}
                        </div>
                    </div>
                {:else}
                    <p>Keep this notebook on all your devices, with any git server.</p>
                    <ol>
                        <li>Make an empty repository at the git server that you use.</li>
                        <li>Paste its address here.</li>
                        <li>Paste an access token that may write to it.</li>
                    </ol>
                {/if}
                {#if $paused}
                    <div class="paused">
                        <p>Sync is off on this device</p>
                        <PillButton
                            kind="quiet"
                            label="Open settings"
                            onclick={() => services.openSettings(null, "sync")}
                        />
                    </div>
                {/if}
                <div class="field">
                    <SectionLabel text="Address" inset />
                    <InputField
                        kind="address"
                        label="Address"
                        placeholder="https://"
                        autocomplete="off"
                        bind:value={address}
                    >
                        {#snippet icon()}<Glyph name="link" />{/snippet}
                    </InputField>
                    {#if blocked}
                        <p class="hint warn">{SetupText.PHONE}</p>
                    {:else if !mobile}
                        <p class="hint">
                            An address with ssh:// or git@ uses the key of this PC and needs no
                            token.
                        </p>
                    {/if}
                </div>
                {#if !keyed}
                    <div class="field">
                        <SectionLabel text="Access token" inset />
                        <InputField
                            type="password"
                            label="Access token"
                            placeholder="Paste the token"
                            autocomplete="off"
                            bind:value={token}
                        >
                            {#snippet icon()}<Glyph name="lock" />{/snippet}
                        </InputField>
                        <p class="hint">
                            Folium keeps the token in the password store of this
                            {mobile ? "device" : "PC"}. It is not shown again.
                        </p>
                    </div>
                {/if}
                <div class="actions">
                    <PillButton
                        type="submit"
                        label={fault ? "Try again" : "Connect"}
                        disabled={!complete || $paused || asking}
                    />
                    {#if occupied}
                        <PillButton
                            kind="quiet"
                            label="Clone it as a second notebook"
                            onclick={clone}
                        />
                    {/if}
                </div>
            </form>
        {/if}
    </div>
</div>

<style>
    .setup {
        height: 100%;
        overflow: auto;
        padding: var(--size-34) var(--size-30);
    }

    .column,
    form,
    .words,
    .field {
        display: flex;
        flex-direction: column;
    }

    .column,
    form {
        gap: var(--size-18);
    }

    .column {
        width: 100%;
        min-height: 100%;
        max-width: var(--width-clone);
        margin: 0 auto;
    }

    form {
        flex: 1;
    }

    h1,
    h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-24);
        font-weight: 700;
        line-height: var(--size-32);
    }

    p,
    ol {
        margin: 0;
        color: var(--color-soft);
        font-size: var(--type-15);
        line-height: var(--leading-22);
        overflow-wrap: anywhere;
    }

    ol {
        display: flex;
        flex-direction: column;
        gap: var(--size-6);
        padding-left: var(--size-20);
    }

    .field {
        gap: var(--size-6);
    }

    .hint {
        padding: 0 var(--size-8);
        color: var(--color-quiet);
        font-size: var(--type-13);
        line-height: var(--leading-20);
    }

    .warn {
        color: var(--color-sun);
    }

    .box {
        --glyph-size: var(--size-20);
        display: flex;
        align-items: flex-start;
        gap: var(--size-10);
        padding: var(--size-14) var(--size-16);
        border-radius: var(--radius-group);
        background: var(--color-group);
    }

    .words {
        flex: 1;
        min-width: 0;
    }

    .title,
    .name {
        color: var(--color-ink);
        font-weight: 700;
    }

    .head {
        display: flex;
        align-items: center;
        gap: var(--size-14);
        min-width: 0;
        --tile-size: var(--size-44);
        --tile-mark: var(--size-24);
    }

    .name {
        font-size: var(--type-21);
    }

    .address {
        color: var(--color-quiet);
        font-size: var(--type-13);
    }

    .paused {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-10);
    }

    .actions {
        display: flex;
        flex-wrap: wrap;
        gap: var(--size-10);
    }

    /* The top bar of a phone names the page, and the buttons stand at its foot. */
    @container folium (max-width: 559.98px) {
        .setup {
            padding: var(--size-16) var(--inset-phone);
        }

        h1 {
            display: none;
        }

        .actions {
            flex-direction: column;
            margin-top: auto;
        }
    }
</style>
