<script lang="ts">
    import { onMount, untrack } from "svelte";
    import type { Repo } from "../../js/bindings/Repo";
    import type { RepoColor } from "../../js/bindings/RepoColor";
    import type { RepoSettings } from "../../js/bindings/RepoSettings";
    import { FileActions } from "../../js/app/FileActions";
    import { RestartOffer } from "../../js/app/RestartOffer";
    import { RepoDye } from "./RepoDye";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import RowGroup from "../look/panels/RowGroup.svelte";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";
    import Switch from "../look/parts/Switch.svelte";
    import type { ShellServices } from "../shell/ShellServices";
    import SettingSelect from "./SettingSelect.svelte";

    interface Props {
        services: ShellServices;
        repo: Repo;
    }
    let { services, repo }: Props = $props();

    const id = $props.id();
    const colors: RepoColor[] = ["Red", "Purple", "Blue", "Green", "Orange"];
    const { trees } = $derived(services.tree);

    let device = $state("");
    let marks = $state(false);
    let external = $state(false);
    let form: HTMLElement;
    let author = $state("");
    let email = $state("");
    let failure = $state("");
    let token = $state("");
    let saved = $state(false);
    let address = $state("");
    // The address that is saved, without a login.
    let present = $state("");
    let saving = $state(false);
    let outcome = $state("");
    const repoId = $derived(repo.id);

    const settings = $derived(repo.settings);
    const times = $derived(
        [...new Set([10, 30, 60, 300, settings.sync_idle_secs])]
            .sort((a, b) => a - b)
            .map((secs) => ({
                value: String(secs),
                label:
                    secs < 60
                        ? `${secs} seconds after you stop typing`
                        : `${secs / 60} ${secs === 60 ? "minute" : "minutes"} after you stop typing`,
            })),
    );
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

    async function rename(name: string): Promise<void> {
        try {
            await services.repos.setDeviceName(name.trim() || device);
            device = name.trim() || device;
        } catch (error) {
            failure = String(error);
        }
    }

    async function saveAuthor(): Promise<void> {
        failure = "";
        try {
            await services.repos.author.save(author, email);
        } catch (error) {
            failure = String(error);
        }
    }

    async function showMarks(on: boolean): Promise<void> {
        failure = "";
        try {
            await services.repos.setShowMarks(on);
            marks = on;
        } catch (error) {
            failure = String(error);
        }
    }

    async function allowExternal(on: boolean): Promise<void> {
        failure = "";
        try {
            const app = await services.api.getAppSettings();
            await services.api.setAppSettings({ ...app, external_content: on });
            external = on;
            form.dispatchEvent(new CustomEvent(RestartOffer.CHANGED, { bubbles: true }));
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
        } catch (error) {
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

    $effect(() => {
        const id = repoId;
        untrack(() => {
            address = present = outcome = "";
            void readAddress(id);
        });
    });

    function remove(): void {
        void new FileActions(services).removeRepo(repo.id, repo.name);
    }

    // A page can allow external content while this screen is open and hidden.
    onMount(() => {
        const again = () => {
            void services.api
                .getAppSettings()
                .then((app) => (external = app.external_content))
                .catch((error) => (failure = String(error)));
        };
        window.addEventListener(RestartOffer.CHANGED, again);
        return () => window.removeEventListener(RestartOffer.CHANGED, again);
    });

    onMount(async () => {
        void services.tree.load(repo.id);
        try {
            const app = await services.repos.appSettings();
            device = app.device_name;
            marks = app.show_marks;
            external = app.external_content;
            const found = await services.repos.author.suggested();
            // What the person typed while this was read stays.
            author ||= found.name ?? "";
            email ||= found.email ?? "";
        } catch (error) {
            failure = String(error);
        }
    });
</script>

<section class="form" aria-labelledby="{id}-title" bind:this={form}>
    <h2 id="{id}-title">{repo.name}</h2>
    {#if failure}<p class="failure" role="alert">{failure}</p>{/if}

    <RowGroup label="Sync">
        <SettingLine
            id="{id}-sync"
            title="Sync"
            text="Folium commits and pushes every changed file in this repo."
        >
            {#snippet end()}
                <Switch
                    label="Sync"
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
        <SettingLine title="Sync automatically">
            {#snippet end()}
                <SettingSelect
                    label="Sync automatically"
                    value={String(settings.sync_idle_secs)}
                    options={times}
                    onchange={(value) => change({ sync_idle_secs: Number(value) })}
                />
            {/snippet}
        </SettingLine>
        <SettingLine title="Commit message" text={"{files} and {device} are filled in."}>
            {#snippet end()}
                <span class="box">
                    <InputField
                        label="Commit message"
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
        <SettingLine
            title="Address"
            text={outcome || "The repo on GitHub or another git server that this repo syncs with."}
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
                    <PillButton kind="quiet" type="submit" label="Save token" disabled={!token} />
                </form>
            {/snippet}
        </SettingLine>
    </RowGroup>

    <RowGroup label="This repo">
        <SettingLine id="{id}-color" title="Color" text="Marks its tabs and its name.">
            {#snippet end()}
                <div class="colors" role="radiogroup" aria-labelledby="{id}-color-title">
                    {#each colors as color (color)}
                        <input
                            type="radio"
                            name="{id}-color"
                            aria-label={color}
                            checked={settings.color === color}
                            style:background={RepoDye.of(color)}
                            onchange={() => change({ color })}
                        />
                    {/each}
                </div>
            {/snippet}
        </SettingLine>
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

    <RowGroup label="This device">
        <SettingLine title="Name of this device" text="Shows in history and in conflicts.">
            {#snippet end()}
                <span class="box">
                    <InputField
                        label="Name of this device"
                        placeholder=""
                        value={device}
                        onchange={(event) => rename(event.currentTarget.value)}
                    >
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                </span>
            {/snippet}
        </SettingLine>
        <SettingLine title="Your name" text="Git writes it into every change that you sync.">
            {#snippet end()}
                <span class="box">
                    <InputField
                        label="Your name"
                        placeholder=""
                        value={author}
                        onchange={(event) => {
                            author = event.currentTarget.value;
                            void saveAuthor();
                        }}
                    >
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                </span>
            {/snippet}
        </SettingLine>
        <SettingLine title="Your email address">
            {#snippet end()}
                <span class="box">
                    <InputField
                        type="email"
                        label="Your email address"
                        placeholder=""
                        value={email}
                        onchange={(event) => {
                            email = event.currentTarget.value;
                            void saveAuthor();
                        }}
                    >
                        {#snippet icon()}<Glyph name="pencil" />{/snippet}
                    </InputField>
                </span>
            {/snippet}
        </SettingLine>
        <SettingLine
            id="{id}-marks"
            title="Show Markdown marks at the cursor"
            text="Shows signs such as ** and # where the cursor is."
        >
            {#snippet end()}
                <Switch
                    label="Show Markdown marks at the cursor"
                    on={marks}
                    aria-describedby="{id}-marks-text"
                    onchange={showMarks}
                />
            {/snippet}
        </SettingLine>
        <SettingLine
            id="{id}-external"
            title="Allow pages to load external content"
            text="Pages can then load scripts, pictures and data from the internet."
        >
            {#snippet end()}
                <Switch
                    label="Allow pages to load external content"
                    on={external}
                    aria-describedby="{id}-external-text"
                    onchange={allowExternal}
                />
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

    h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-19);
        font-weight: 700;
        line-height: var(--size-26);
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

    .colors {
        display: flex;
        gap: var(--size-12);
    }

    .colors input {
        appearance: none;
        width: var(--size-22);
        height: var(--size-22);
        margin: 0;
        border-radius: var(--radius-round);
        cursor: pointer;
    }

    .colors input:checked {
        box-shadow:
            0 0 0 var(--size-2) var(--color-group),
            0 0 0 var(--size-4) var(--color-ink);
    }

    .colors input:focus-visible {
        outline: var(--focus-ring);
        outline-offset: var(--size-6);
    }

    @media (pointer: coarse) {
        .colors input {
            width: var(--size-touch);
            height: var(--size-touch);
        }

        .colors {
            flex-wrap: wrap;
        }
    }
</style>
