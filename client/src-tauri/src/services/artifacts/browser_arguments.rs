// The arguments of a WebView2 window. Its network block is among them, and it cannot change
// while the window lives.
pub struct BrowserArguments;

impl BrowserArguments {
    const BLOCK: [&str; 3] = [
        "--proxy-server=",
        "--proxy-bypass-list=",
        "--force-webrtc-ip-handling-policy=",
    ];

    // `written` holds the block. `external` takes it out.
    pub fn of(written: &str, external: bool) -> String {
        written
            .split(' ')
            .filter(|one| !external || !Self::BLOCK.iter().any(|start| one.starts_with(start)))
            .collect::<Vec<_>>()
            .join(" ")
    }
}
