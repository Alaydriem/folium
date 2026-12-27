/** The hosts that a page asks for, from the messages of its frame. A message is hostile input. */
export class PageHosts {
    // A host and perhaps a port, and nothing else.
    static readonly HOST = /^[A-Za-z0-9.-]+(:[0-9]{1,5})?$/;
    static readonly LONGEST = 253;
    static readonly MOST = 100;

    /** `hosts` with the host of this message, when the message is of this kind and is sound. */
    static with(hosts: string[], kind: "blocked" | "loaded", data: unknown): string[] {
        const told = data as { folium?: unknown; kind?: unknown; host?: unknown } | null;
        if (told?.folium !== "external" || told.kind !== kind) return hosts;
        const host = told.host;
        if (typeof host !== "string" || host.length > PageHosts.LONGEST) return hosts;
        if (!PageHosts.HOST.test(host) || hosts.includes(host)) return hosts;
        return hosts.length < PageHosts.MOST ? [...hosts, host] : hosts;
    }

    /** The line beside the page: the first host, and how many others there are. */
    static line(external: boolean, restart: boolean, hosts: string[]): string {
        const more = hosts.length - 1;
        const rest = more > 0 ? ` and ${more} more` : "";
        // The setting can be on while the window still keeps every page from the network.
        const open = restart ? "Blocked until restart:" : "Loads from";
        return `${external ? open : "Blocked:"} ${hosts[0]}${rest}`;
    }
}
