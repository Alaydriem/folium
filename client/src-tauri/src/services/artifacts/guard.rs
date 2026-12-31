use tauri::http::HeaderMap;

// What keeps an artifact inside its frame: the address of the protocol, the policy of each
// response and the script that runs in every frame.
pub struct ArtifactGuard;

impl ArtifactGuard {
    // The protocol that serves artifacts. The CSP in tauri.conf.json names it too.
    pub const SCHEME: &str = "artifact";

    // For a file that is only shown: opened as a page, it runs nothing.
    pub const FILE_POLICY: &str =
        "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:";

    pub const REFUSED_POLICY: &str = "sandbox; default-src 'none'";

    // Runs in every frame before the page's scripts. CSP has no working switch for WebRTC, so an
    // artifact frame (opaque origin) loses the constructors.
    pub const FRAME_SCRIPT: &str = r#"
if (self.origin === "null" || location.hostname === "artifact.localhost" || location.protocol === "artifact:")
    for (const n of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"])
        Object.defineProperty(window, n, { value: undefined, writable: false, configurable: false });
// A sandboxed page has no working localStorage, so an artifact page gets one. The app puts the
// data in the name of the frame, which is there before any script of the page. Writes go to the
// app as messages. A frame inside a frame gets nothing.
if ((location.hostname === "artifact.localhost" || location.protocol === "artifact:")
        && (window === window.top || window.parent === window.top))
(() => {
    const MARK = "folium-storage:";
    const LIMIT = 1048576;
    // Taken now, so that the page cannot put others in their place and read the token.
    const stringify = JSON.stringify;
    const list = Array.from;
    let given = null;
    // Read before any script of the page can change the address. Each write carries it, so the
    // app takes only writes of the page that it gave the data to.
    const here = location.pathname;
    if (window.name.startsWith(MARK)) {
        try {
            given = JSON.parse(window.name.slice(MARK.length));
            // The data is for one page. Another page of the frame only removes it.
            if (new URL(given.page).pathname !== location.pathname) given = null;
        } catch {
            given = null;
        }
        // Cleared before any script of the page can read it.
        window.name = "";
    }
    const app = window.parent;
    const post = given && app && app !== window ? app.postMessage.bind(app) : null;
    const token = given ? given.token : null;
    const encoder = new TextEncoder();
    const bytes = (name, value) => encoder.encode(name).length + encoder.encode(value).length;

    const make = (data, report) => {
        let size = 0;
        for (const [name, value] of data) size += bytes(name, value);
        let keys = null;
        const methods = {
            get length() {
                return data.size;
            },
            key(index) {
                keys = keys || Array.from(data.keys());
                return keys[index >>> 0] ?? null;
            },
            getItem(name) {
                return data.get(String(name)) ?? null;
            },
            setItem(name, value) {
                name = String(name);
                value = String(value);
                const old = data.get(name);
                const next = size - (old === undefined ? 0 : bytes(name, old)) + bytes(name, value);
                if (next > LIMIT)
                    throw new DOMException("The quota of this storage is exceeded.", "QuotaExceededError");
                if (old === value) return;
                if (old === undefined) keys = null;
                size = next;
                data.set(name, value);
                report("set", name, value);
            },
            removeItem(name) {
                name = String(name);
                const old = data.get(name);
                if (old === undefined) return;
                size -= bytes(name, old);
                data.delete(name);
                keys = null;
                report("remove", name);
            },
            clear() {
                if (data.size === 0) return;
                data.clear();
                size = 0;
                keys = null;
                report("clear");
            },
        };
        // The methods are on the prototype, so the object itself holds only the stored names.
        return new Proxy(Object.create(methods), {
            get(target, name) {
                if (typeof name !== "string" || name in target) return Reflect.get(target, name);
                return data.get(name);
            },
            set(target, name, value) {
                if (typeof name !== "string") return Reflect.set(target, name, value);
                methods.setItem(name, value);
                return true;
            },
            defineProperty(target, name, descriptor) {
                if (typeof name !== "string") return false;
                methods.setItem(name, descriptor.value);
                return true;
            },
            deleteProperty(target, name) {
                if (typeof name === "string") methods.removeItem(name);
                return true;
            },
            has(target, name) {
                return data.has(name) || name in target;
            },
            ownKeys() {
                return Array.from(data.keys());
            },
            getOwnPropertyDescriptor(target, name) {
                if (!data.has(name)) return undefined;
                return { value: data.get(name), writable: true, enumerable: true, configurable: true };
            },
        });
    };

    const local = new Map(given ? given.data : []);
    // A reload is a new document, which finds its data in the name again. The name is set when
    // the page is about to leave: the webview reads it before the old document is unloaded.
    let leaving = false;
    const keep = () => {
        window.name = MARK + stringify({ token, page: given.page, data: list(local) });
    };
    if (given)
        window.addEventListener("beforeunload", () => {
            leaving = true;
            keep();
        });
    const send = (op, name, value) => {
        if (post) post({ folium: "storage", token, page: here, op, name, value }, "*");
        if (leaving) keep();
    };
    for (const [property, storage] of [
        ["localStorage", make(local, send)],
        ["sessionStorage", make(new Map(), () => {})],
    ])
        Object.defineProperty(window, property, { value: storage, enumerable: true, configurable: false });
})();
// Tells the app of presses, and which hosts the page asks for, so that the app can say it beside
// the page. A host that was blocked comes from the policy, and one that was loaded from the
// resource timing.
if ((location.hostname === "artifact.localhost" || location.protocol === "artifact:")
        && window !== window.top && window.parent === window.top)
(() => {
    const app = window.parent;
    const post = app.postMessage.bind(app);
    // A press in the page does not reach the app, so it is told. Only the fact of it.
    window.addEventListener("pointerdown", (e) => {
        if (e.isTrusted) post({ folium: "press" }, "*");
    }, true);
    const Address = URL;
    const told = new Set();
    const tell = (kind, address) => {
        let url;
        try {
            url = new Address(address);
        } catch {
            return;
        }
        if (!/^(https?|wss?):$/.test(url.protocol) || url.hostname === "artifact.localhost") return;
        const key = kind + " " + url.host;
        if (told.has(key) || told.size >= 100) return;
        told.add(key);
        post({ folium: "external", kind, host: url.host }, "*");
    };
    window.addEventListener("securitypolicyviolation", (e) => tell("blocked", e.blockedURI), true);
    new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) tell("loaded", entry.name);
    }).observe({ type: "resource", buffered: true });
})();
"#;

    // True for a request that says it comes from an artifact.
    pub fn from_artifact(headers: &HeaderMap) -> bool {
        headers
            .get("origin")
            .and_then(|origin| origin.to_str().ok())
            .map(str::to_ascii_lowercase)
            .is_some_and(|origin| {
                origin == "http://artifact.localhost"
                    || origin == "https://artifact.localhost"
                    || origin.starts_with("artifact:")
            })
    }

    // How the webview names the protocol: Windows and Android have no custom schemes.
    pub fn origin() -> &'static str {
        if cfg!(any(windows, target_os = "android")) {
            "http://artifact.localhost"
        } else {
            "artifact://localhost"
        }
    }

    // For the page that shows one picture: it loads that file and runs nothing.
    pub fn copy_policy(picture: &str) -> String {
        format!("sandbox; default-src 'none'; img-src {picture}; style-src 'unsafe-inline'")
    }

    // `folder` is the one address that the page may load files from, with its last slash. An
    // external page may also load over https and wss. Never over http or ws: the commands of the
    // app answer on http.
    pub fn page_policy(folder: &str, external: bool) -> String {
        let (web, socket, frames) = if external {
            (" https:", " wss:", "https:")
        } else {
            ("", "", "'none'")
        };
        format!(
            "sandbox allow-scripts; default-src 'none'; \
             script-src 'unsafe-inline' 'unsafe-eval' blob: data: {folder}{web}; \
             style-src 'unsafe-inline' {folder}{web}; img-src data: blob: {folder}{web}; \
             font-src data: {folder}{web}; media-src data: blob: {folder}{web}; worker-src blob:; \
             connect-src data: blob:{web}{socket}; frame-src {frames}; object-src 'none'; \
             form-action 'none'; base-uri 'none'"
        )
    }
}
