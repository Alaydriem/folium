<script lang="ts">
    import { untrack } from "svelte";
    import { PhoneContext } from "../../components/phone/PhoneContext";
    import PhoneIdea from "../../components/phone/PhoneIdea.svelte";
    import type { PhoneShell } from "../../components/phone/PhoneShell";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";

    interface Props {
        services: ShellServices;
        phone: PhoneShell;
    }
    let { services, phone }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        PhoneContext.provide(phone);
    });
</script>

<PhoneIdea onclose={() => void phone.back()} />
