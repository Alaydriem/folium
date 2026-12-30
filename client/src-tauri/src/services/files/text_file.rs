use std::fs::File;
use std::io::Read;
use std::path::Path;
use std::str;

// Which files are text: by the ending of the name, and for an unknown one by what is inside.
pub struct TextFile;

impl TextFile {
    // The page has the same list, in TextEndings.ts.
    pub const TEXT_ENDINGS: &[&str] = &[
        "txt",
        "text",
        "log",
        "csv",
        "tsv",
        "json",
        "jsonc",
        "json5",
        "js",
        "mjs",
        "cjs",
        "jsx",
        "ts",
        "tsx",
        "mts",
        "cts",
        "css",
        "scss",
        "less",
        "py",
        "pyi",
        "rb",
        "php",
        "rs",
        "go",
        "java",
        "kt",
        "kts",
        "c",
        "h",
        "cpp",
        "hpp",
        "cc",
        "cs",
        "swift",
        "lua",
        "pl",
        "r",
        "sh",
        "bash",
        "zsh",
        "fish",
        "ps1",
        "psm1",
        "bat",
        "cmd",
        "sql",
        "toml",
        "yaml",
        "yml",
        "xml",
        "ini",
        "cfg",
        "conf",
        "env",
        "properties",
        "gradle",
        "vue",
        "svelte",
        "tex",
        "rst",
        "diff",
        "patch",
        "mcfunction",
        "mcmeta",
        "lang",
    ];
    // Files with these endings are never read to find out what they are.
    const OTHER_ENDINGS: &[&str] = &[
        // Media
        "png",
        "jpg",
        "jpeg",
        "gif",
        "webp",
        "svg",
        "bmp",
        "avif",
        "ico",
        "heic",
        "tif",
        "tiff",
        "psd",
        "ai",
        "mp3",
        "wav",
        "ogg",
        "flac",
        "m4a",
        "aac",
        "opus",
        "mp4",
        "mkv",
        "avi",
        "mov",
        "webm",
        "wmv",
        // Fonts
        "ttf",
        "otf",
        "woff",
        "woff2",
        "eot",
        // Archives
        "zip",
        "7z",
        "rar",
        "tar",
        "gz",
        "tgz",
        "bz2",
        "xz",
        "zst",
        "iso",
        "mcpack",
        "mcaddon",
        "mcworld",
        // Office
        "pdf",
        "doc",
        "docx",
        "xls",
        "xlsx",
        "ppt",
        "pptx",
        "odt",
        "ods",
        "odp",
        "rtf",
        "pages",
        "numbers",
        "key",
        "epub",
        // Databases
        "db",
        "sqlite",
        "sqlite3",
        "mdb",
        "accdb",
        // Programs and shortcuts
        "exe",
        "com",
        "scr",
        "pif",
        "cpl",
        "msi",
        "lnk",
        "url",
        "hta",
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
        "dll",
        "so",
        "dylib",
        "bin",
        "class",
        "o",
        "obj",
        "lib",
        "a",
        "wasm",
        "pyc",
        // Game data, which a world holds in thousands of files
        "nbt",
        "mcstructure",
        "dat",
        "mca",
        "ldb",
        "schem",
        "apk",
        "ipa",
        "dmg",
        "deb",
        "rpm",
    ];
    // In bytes.
    const READ: usize = 4096;

    // Nothing for a name that does not tell.
    pub fn by_name(name: &str) -> Option<bool> {
        let (_, ending) = name.rsplit_once('.')?;
        let ending = ending.to_ascii_lowercase();
        if Self::TEXT_ENDINGS.contains(&ending.as_str()) {
            return Some(true);
        }
        Self::OTHER_ENDINGS
            .contains(&ending.as_str())
            .then_some(false)
    }

    // Text is UTF-8 with no zero byte. A file that cannot be read is not text.
    pub fn by_content(file: &Path) -> bool {
        Self::start(file).is_some()
    }

    // The first 4 KB of a text file, without a letter that is cut at their end. None for a file
    // that is not text.
    pub fn start(file: &Path) -> Option<String> {
        let mut start = Vec::with_capacity(Self::READ);
        let open = File::open(file).ok()?;
        let longer = open
            .metadata()
            .is_ok_and(|metadata| metadata.len() > Self::READ as u64);
        open.take(Self::READ as u64).read_to_end(&mut start).ok()?;
        if start.contains(&0) {
            return None;
        }
        if let Err(e) = str::from_utf8(&start) {
            // A letter that is cut where the read part ends is whole in the file.
            if !longer || e.error_len().is_some() {
                return None;
            }
            start.truncate(e.valid_up_to());
        }
        String::from_utf8(start).ok()
    }
}
