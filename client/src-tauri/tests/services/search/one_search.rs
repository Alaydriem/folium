use std::fs;
use std::path::{Path, PathBuf};

// The sources of the app. Another folder can be given, to see the guard fail on a broken copy.
struct Sources {
    root: PathBuf,
}

impl Sources {
    fn new() -> Self {
        let root = std::env::var("FOLIUM_GUARD_SOURCES")
            .map(PathBuf::from)
            .unwrap_or_else(|_| Path::new(env!("CARGO_MANIFEST_DIR")).join("src"));
        Self { root }
    }

    // The Rust files outside `home` that name `word`, whatever its case.
    fn naming(&self, word: &str, home: &str) -> Vec<String> {
        let word = word.to_lowercase();
        let mut found = Vec::new();
        let mut folders = vec![self.root.clone()];
        let mut read = 0;
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(folder).expect("a folder of the sources") {
                let path = entry.expect("an entry of the sources").path();
                if path.is_dir() {
                    folders.push(path);
                    continue;
                }
                if path.extension().is_none_or(|extension| extension != "rs") {
                    continue;
                }
                read += 1;
                let name = path
                    .strip_prefix(&self.root)
                    .expect("a path in the sources")
                    .to_string_lossy()
                    .replace('\\', "/");
                let text = fs::read_to_string(&path).expect("a source file");
                if !name.starts_with(home) && text.to_lowercase().contains(&word) {
                    found.push(name);
                }
            }
        }
        assert!(read > 0, "no source was read");
        found.sort();
        found
    }
}

#[test]
fn text_is_folded_only_by_the_search() {
    let found = Sources::new().naming("TextFold", "services/search/");

    assert_eq!(found, Vec::<String>::new());
}

#[test]
fn fts5_is_named_only_by_its_backend() {
    let found = Sources::new().naming("fts5", "services/search/backend/");

    assert_eq!(found, Vec::<String>::new());
}
