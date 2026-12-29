<script lang="ts">
    import { untrack } from "svelte";
    import { PhoneContext } from "../../components/phone/PhoneContext";
    import PhoneIdea from "../../components/phone/PhoneIdea.svelte";
    import PhonePages from "../../components/phone/PhonePages.svelte";
    import type { PhoneShell } from "../../components/phone/PhoneShell";
    import RepoPicker from "../../components/look/panels/RepoPicker.svelte";
    import DeviceSettings from "../../components/repos/DeviceSettings.svelte";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";

    interface Props {
        services: ShellServices;
        phone: PhoneShell;
        part?: "pages" | "idea" | "picker" | "settings";
    }
    let { services, phone, part = "pages" }: Props = $props();

    const choice = untrack(() => {
        ShellContext.provide(services);
        PhoneContext.provide(phone);
        return services.viewChoice();
    });
</script>

{#snippet none()}{/snippet}

{#if part === "idea"}
    <PhoneIdea onclose={() => void phone.back()} />
{:else if part === "picker"}
    <RepoPicker api={services.api} {choice} counts={{}} />
{:else if part === "settings"}
    <DeviceSettings {services} notebooks={none} shown />
{:else}
    <PhonePages />
{/if}
