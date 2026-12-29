use std::fs;
use std::path::{Component, Path, PathBuf};

// How the folder of a repo is written in the app data. A system can move the app data to another
// place, so a repo inside it is kept by its path from there. Any other repo keeps its full path.
pub(crate) struct RootPlace {
    data_dir: PathBuf,
}

impl RootPlace {
    // Where Folium puts the repos that it makes itself.
    pub const OWN: &'static str = "repos";

    pub fn new(data_dir: PathBuf) -> Self {
        Self { data_dir }
    }

    pub fn to_stored(&self, root: &Path) -> String {
        self.inside(root)
            .unwrap_or_else(|| root.to_string_lossy().into_owned())
    }

    pub fn to_full(&self, stored: &str) -> Result<PathBuf, anyhow::Error> {
        if Self::is_full(stored) {
            let root = PathBuf::from(stored);
            return Ok(match self.moved(stored) {
                Some(moved) if !root.is_dir() => moved,
                _ => root,
            });
        }
        let path = Path::new(stored);
        let inside = path
            .components()
            .all(|part| matches!(part, Component::Normal(_)));
        let root = self.data_dir.join(path.components().collect::<PathBuf>());
        // On Windows a drive inside the path is a normal part, but a join with it starts again there.
        if stored.is_empty() || !inside || !root.starts_with(&self.data_dir) {
            anyhow::bail!("the folder of a notebook leaves the app data");
        }
        Ok(root)
    }

    // Folium made this folder in its own data.
    pub fn is_own(&self, root: &Path) -> bool {
        self.inside(root)
            .is_some_and(|path| path.starts_with(&format!("{}/", Self::OWN)))
    }

    // The path with its links resolved, as far as it exists.
    pub fn real(path: &Path) -> PathBuf {
        for ancestor in path.ancestors() {
            if let Ok(mut real) = fs::canonicalize(ancestor) {
                if let Ok(rest) = path.strip_prefix(ancestor) {
                    real.extend(rest.components());
                }
                return real;
            }
        }
        path.to_path_buf()
    }

    fn inside(&self, root: &Path) -> Option<String> {
        let rest = match root.strip_prefix(&self.data_dir) {
            Ok(rest) => rest.to_path_buf(),
            Err(_) => Self::real(root)
                .strip_prefix(Self::real(&self.data_dir))
                .ok()?
                .to_path_buf(),
        };
        let parts: Option<Vec<String>> = rest
            .components()
            .map(|part| match part {
                Component::Normal(name) => name.to_str().map(str::to_string),
                _ => None,
            })
            .collect();
        parts
            .filter(|parts| !parts.is_empty())
            .map(|parts| parts.join("/"))
    }

    // A full path of any system, because it says nothing about the one that reads it.
    fn is_full(stored: &str) -> bool {
        stored.starts_with(['/', '\\']) || stored.as_bytes().get(1) == Some(&b':')
    }

    // The folder in the app data of today, for a full path into the app data of before.
    fn moved(&self, stored: &str) -> Option<PathBuf> {
        let mut parts = stored.rsplit(['/', '\\']);
        let (name, id, own) = (parts.next()?, parts.next()?, parts.next()?);
        let plain = |part: &str| !part.is_empty() && part != "." && part != "..";
        if own != Self::OWN || !plain(name) || !plain(id) {
            return None;
        }
        let moved = self.data_dir.join(Self::OWN).join(id).join(name);
        moved.is_dir().then_some(moved)
    }
}
