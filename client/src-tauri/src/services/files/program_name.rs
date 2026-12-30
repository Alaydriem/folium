// The name of a program or a shortcut. A synced notebook can bring one, and it must not run.
pub struct ProgramName;

impl ProgramName {
    // No "js" and no "ps1": a notebook holds code samples that a person opens in an editor.
    const ENDINGS: [&str; 29] = [
        "exe",
        "com",
        "scr",
        "pif",
        "cpl",
        "msi",
        "lnk",
        "url",
        "hta",
        "bat",
        "cmd",
        "vbs",
        "vbe",
        "jse",
        "wsf",
        "wsh",
        "jar",
        "msc",
        "reg",
        "msix",
        "appx",
        "appref-ms",
        "application",
        "scf",
        "inf",
        "msixbundle",
        "appxbundle",
        "appinstaller",
        "msp",
    ];

    pub fn is_one(name: &str) -> bool {
        // Windows drops these at the end of a name, so "a.exe." starts the same file.
        let name = name.trim_end_matches(['.', ' ']);
        name.rsplit_once('.').is_some_and(|(_, ending)| {
            Self::ENDINGS
                .iter()
                .any(|program| ending.eq_ignore_ascii_case(program))
        })
    }
}
