// The name of a source file, as a report may hold it: a file of this repository, or a crate with
// the path inside it. A path of the computer it was built or runs on never passes.
pub struct FramePath;

impl FramePath {
    // Where the sources of this build lay.
    const MANIFEST: &'static str = env!("CARGO_MANIFEST_DIR");
    const OWN: [&'static str; 3] = ["client/", "common/", "src/"];
    const BUILT: &'static str = "target/";
    const LONGEST: usize = 260;

    pub fn clean(path: &str) -> Option<String> {
        let path = path.replace('\\', "/");
        let clean = Self::of_crate(&path)
            .or_else(|| Self::of_standard_library(&path))
            .or_else(|| Self::of_repository(&path))?;
        Self::is_plain(&clean).then_some(clean)
    }

    // Whether a clean name is a file of Folium.
    pub fn is_own(clean: &str) -> bool {
        Self::OWN.iter().any(|folder| clean.starts_with(folder))
    }

    fn of_crate(path: &str) -> Option<String> {
        if let Some((_, rest)) = path.split_once("/registry/src/") {
            // The folder of the index comes before the crate.
            return rest.split_once('/').map(|(_, inside)| inside.to_string());
        }
        let (_, rest) = path.split_once("/git/checkouts/")?;
        let (checkout, rest) = rest.split_once('/')?;
        let (_, inside) = rest.split_once('/')?;
        let name = checkout.rsplit_once('-').map_or(checkout, |(name, _)| name);
        Some(format!("{name}/{inside}"))
    }

    fn of_standard_library(path: &str) -> Option<String> {
        if let Some(rest) = path.strip_prefix("/rustc/") {
            return rest
                .split_once('/')
                .map(|(_, inside)| format!("rust/{inside}"));
        }
        path.split_once("/lib/rustlib/src/rust/")
            .map(|(_, inside)| format!("rust/{inside}"))
    }

    // The compiler writes a file of this workspace from its root, and debug data in full.
    fn of_repository(path: &str) -> Option<String> {
        if Self::is_own(path) {
            return Some(path.to_string());
        }
        let manifest = Self::MANIFEST.replace('\\', "/");
        let root = manifest.strip_suffix("client/src-tauri")?;
        let start = path.get(..root.len())?;
        if !start.eq_ignore_ascii_case(root) {
            return None;
        }
        let inside = &path[root.len()..];
        (Self::is_own(inside) || inside.starts_with(Self::BUILT)).then(|| inside.to_string())
    }

    fn is_plain(path: &str) -> bool {
        path.len() <= Self::LONGEST
            && path
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || "._-+/".contains(c))
            && path.split('/').all(|part| !matches!(part, "" | "." | ".."))
    }
}
