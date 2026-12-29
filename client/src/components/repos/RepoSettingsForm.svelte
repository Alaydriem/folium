<script lang="ts">
    import { onMount, untrack } from "svelte";
    import type { Repo } from "../../js/bindings/Repo";
    import type { RepoSettings } from "../../js/bindings/RepoSettings";
    import { FileActions } from "../../js/app/FileActions";
    import { SyncText } from "../sync/SyncText";
    import { RepoDye } from "./RepoDye";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import RepoSign from "../look/parts/RepoSign.svelte";
    import Switch from "../look/parts/Switch.svelte";
    import type { ShellServices } from "../shell/ShellServices";
    import DyePicker from "./DyePicker.svelte";
    import SettingSelect from "./SettingSelect.svelte";

    interface Props {
        services: ShellServices;
        repo: Repo;
        // False while another page of the settings stands in its place.
        shown?: boolean;
        // False while another tab stands in front.
        active?: boolean;
    }
    let { services, repo, shown = true, active = true }: Props = $props();

    const id = $props.id();
    const { trees } = $derived(services.tree);
    const { jobs } = untrack(() => services.repos.setups);

    let failure = $state("");
    let token = $state("");
    let saved = $state(false);
    let address = $state("");
    // The address that is saved, without a login.
    let present = $state("");
    // The repo that `present` was read for.
    let presentOf = $state("");
    let saving = $state(false);
    // The address could not be read, so the rows show and a person can still set it.
    let unread = $state(false);
    let outcome = $state("");
    const repoId = $derived(repo.id);
    // With no address the switch only keeps versions on this device.
    const local = $derived(presentOf === repoId && !present);
    const switchName = $derived(local ? "Keep versions" : "Sync");

    const settings = $derived(repo.settings);
    const times = $derived(
        [...new Set([30, 60, 300, 600, 1800, settings.sync_idle_secs])]
            .sort((a, b) => a - b)
            .map((secs) => ({
                value: String(secs),
                label:
                    secs < 60
                        ? `${secs} seconds`
                        : `${secs / 60} ${secs === 60 ? "minute" : "minutes"}`,
            })),
    );
    const pauseName = $derived(local ? "Keep a version" : "Sync automatically");
    const limits = $derived(
        [...new Set([10, 20, 50, 100, settings.deletion_limit])]
            .sort((a, b) => a - b)
            .map((files) => ({ value: String(files), label: `More than ${files} files at once` })),
    );
    // The top folders of the repo, with the one that is set even before it exists.
    const folders = $derived(
        [
            ...new Set([
                settings.inbox_folder,
                ...($trees[repo.id]?.entries ?? [])
                    .filter((entry) => entry.kind === "Folder")
                    .map((entry) => entry.path),
            ]),
        ]
            .sort()
            .map((path) => ({ value: path, label: path })),
    );

    async function change(next: Partial<RepoSettings>): Promise<void> {
        failure = "";
        try {
            await services.repos.change(repo.id, next);
        } catch (error) {
            failure = String(error);
        }
    }

    async function saveToken(): Promise<void> {
        failure = "";
        saved = false;
        try {
            await services.repos.saveToken(repo.id, token);
            token = "";
            saved = true;
        } catch (error) {
            failure = String(error);
        }
    }

    async function readAddress(id: string): Promise<void> {
        try {
            const found = (await services.repos.address(id)) ?? "";
            if (id !== repoId) return;
            // What the person typed while this was read stays.
            if (address === present) address = found;
            present = found;
            presentOf = id;
            unread = false;
        } catch (error) {
            unread = true;
            failure = String(error);
        }
    }

    async function saveAddress(): Promise<void> {
        if (saving || !address.trim() || address.trim() === present) return;
        failure = "";
        outcome = "";
        saving = true;
        try {
            const needed = await services.repos.saveAddress(repoId, address.trim());
            address = present;
            await readAddress(repoId);
            saved = false;
            outcome = needed
                ? "Saved. The old token or login is not used for this address. " +
                  "Add a token under Access token."
                : "Saved.";
        } catch (error) {
            failure = String(error);
        } finally {
            saving = false;
        }
    }

    // Read each time the page is seen: the address may have changed in another place, or a
    // setup may have ended.
    const ended = $derived($jobs[repoId]?.outcome);
    $effect(() => {
        const id = repoId;
        void ended;
        if (shown && active) untrack(() => void readAddress(id));
    });

    function remove(): void {
        void new FileActions(services).removeRepo(repo.id, repo.name);
    }

    // A token that is typed does not stay in a page that is not seen.
    $effect(() => {
        if (!shown) token = "";
    });

    onMount(() => void services.tree.load(repo.id));
</script>

<section class="form" aria-labelledby="{id}-title">
    <header>
        <span class="mark">
            <RepoSign color={RepoDye.of(settings)} icon={RepoDye.icon(settings)} />
        </span>
        <h1 id="{id}-title">{repo.name}</h1>
    </header>
    {#if failure}<p class="failure" role="alert">{failure}</p>{/if}

    <div data-part="color">
        <RowGroup label="Color and icon">
            <DyePicker {settings} onchange={change} />
        </RowGroup>
    </div>

    <RowGroup label="Sync">
        <SettingLine
            id="{id}-sync"
            title={switchName}
            text={local
                ? SyncText.KEEPS
                : "Folium sends and receives every changed file in this notebook."}
        >
            {#snippet end()}
                <Switch
                    label={switchName}
                    on={settings.sync_on}
                    aria-describedby="{id}-sync-text"
                    onchange={(on) => change({ sync_on: on })}
                />
            {/snippet}
        </SettingLine>
        {#if settings.sync_branch}
            <SettingLine
                title="Branch"
                text="Sync works only on the branch that was active when it was turned on."
            >
                {#snippet end()}<span class="value">{settings.sync_branch}</span>{/snippet}
            </SettingLine>
        {/if}
        <SettingLine
            title={pauseName}
            text={local
                ? "After you stop typing. Leaving the note keeps one at once."
                : "After you stop typing. Leaving the note sends it at once."}
        >
            {#snippet end()}
                <SettingSelect
                    label={pauseName}
                    value={String(settings.sync_idle_secs)}
                    options={times}
                    onchange={(value) => change({ sync_idle_secs: Number(value) })}
                />
            {/snippet}
        </SettingLine>
        <SettingLine title="Text of a version" text={"{files} and {device} are filled in."}>
            {#snippet end()}
                <span class="box">
                    <InputField
                        label="Text of a version"
                        placeholder=""
                        value={settings.commit_message}
                        onchange={(event) => change({ commit_message: event.currentTarget.value })}
                    >
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                </span>
            {/snippet}
        </SettingLine>
        <SettingLine title="Stop and ask before removing">
            {#snippet end()}
                <SettingSelect
                    label="Stop and ask before removing"
                    value={String(settings.deletion_limit)}
                    options={limits}
                    onchange={(value) => change({ deletion_limit: Number(value) })}
                />
            {/snippet}
        </SettingLine>
        {#if local}
            <SettingLine
                title="Only on this device"
                text="Sync keeps this notebook on all your devices, and keeps its history on a git server."
            >
                {#snippet end()}
                    <PillButton
                        kind="quiet"
                        on="lift"
                        label="Set up sync"
                        onclick={() => services.setUpSync(repoId)}
                    />
                {/snippet}
            </SettingLine>
        {:else if present || unread}
            <SettingLine
                title="Address"
                text={outcome || "The git repository that this notebook syncs with."}
            >
                {#snippet end()}
                    <form
                        class="entry"
                        onsubmit={(event) => {
                            event.preventDefault();
                            void saveAddress();
                        }}
                    >
                        <span class="box">
                            <InputField
                                kind="address"
                                label="Address"
                                placeholder="Address"
                                autocomplete="off"
                                bind:value={address}
                            >
                                {#snippet icon()}<Glyph name="link" />{/snippet}
                            </InputField>
                        </span>
                        <PillButton
                            kind="quiet"
                            type="submit"
                            label="Save address"
                            disabled={saving || !address.trim() || address.trim() === present}
                        />
                    </form>
                {/snippet}
            </SettingLine>
            <SettingLine
                title="Access token"
                text={saved
                    ? "Saved. It is not shown again."
                    : "For an address that needs one. It is not shown again after you save it."}
            >
                {#snippet end()}
                    <form
                        class="entry"
                        onsubmit={(event) => {
                            event.preventDefault();
                            void saveToken();
                        }}
                    >
                        <span class="box">
                            <InputField
                                type="password"
                                label="Access token"
                                placeholder="New token"
                                autocomplete="off"
                                bind:value={token}
                            >
                                {#snippet icon()}<Glyph name="lock" />{/snippet}
                            </InputField>
                        </span>
                        <PillButton
                            kind="quiet"
                            type="submit"
                            label="Save token"
                            disabled={!token}
                        />
                    </form>
                {/snippet}
            </SettingLine>
        {/if}
    </RowGroup>

    <RowGroup label="This notebook">
        <SettingLine title="New ideas from the phone go to">
            {#snippet end()}
                <SettingSelect
                    label="New ideas from the phone go to"
                    value={settings.inbox_folder}
                    options={folders}
                    onchange={(value) => change({ inbox_folder: value })}
                />
            {/snippet}
        </SettingLine>
        <SettingLine title="Remove from Folium" text="Its files stay where they are.">
            {#snippet end()}
                <PillButton kind="danger" label="Remove from Folium" onclick={remove} />
            {/snippet}
        </SettingLine>
    </RowGroup>
</section>

<style>
    .form {
        display: flex;
        flex-direction: column;
        gap: var(--size-18);
        min-width: 0;
    }

    header {
        --mark-size: var(--size-24);
        display: flex;
        align-items: center;
        gap: var(--size-10);
        min-width: 0;
        padding-left: var(--size-8);
    }

    .mark {
        display: flex;
        flex: none;
    }

    h1 {
        min-width: 0;
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-24);
        font-weight: 700;
        line-height: var(--size-32);
        overflow-wrap: anywhere;
    }

    .failure {
        margin: 0;
        color: var(--color-clay);
        overflow-wrap: anywhere;
    }

    /* A wide control goes under its words when there is no room beside them. */
    .form :global(.setting) {
        flex-wrap: wrap;
        row-gap: var(--size-8);
    }

    .form :global(.setting > .words) {
        min-width: var(--size-200);
    }

    .box {
        display: block;
        width: var(--width-setting);
        max-width: 100%;
    }

    .entry {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--size-8);
        max-width: 100%;
    }

    .value {
        color: var(--color-soft);
        font-family: var(--font-mono);
        font-size: var(--type-13);
        overflow-wrap: anywhere;
    }
</style>
