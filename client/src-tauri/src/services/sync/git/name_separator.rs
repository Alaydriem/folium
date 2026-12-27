use std::collections::{BTreeMap, HashMap, HashSet};

use git2::Oid;

use super::conflict_namer::ConflictNamer;
use super::workdir::Workdir;

// Gives each file of a merged tree a name that this system can hold beside the others. The file
// that moves is named after the device it came from.
pub(crate) struct NameSeparator<'w, 'r> {
    workdir: &'w Workdir<'r>,
    device: String,
    seconds: i64,
}

impl<'w, 'r> NameSeparator<'w, 'r> {
    pub fn new(workdir: &'w Workdir<'r>, device: String, seconds: i64) -> Self {
        Self {
            workdir,
            device,
            seconds,
        }
    }

    // `mine` holds the files that this repo has already; they keep their names.
    pub fn separate(
        &self,
        files: &mut BTreeMap<String, (u32, Oid)>,
        mine: &BTreeMap<String, (u32, Oid)>,
    ) {
        self.folder_clashes(files);
        self.name_clashes(files, mine);
    }

    // A file and a folder cannot share a name. The file moves aside.
    fn folder_clashes(&self, files: &mut BTreeMap<String, (u32, Oid)>) {
        let folders: HashSet<String> = files
            .keys()
            .flat_map(|path| {
                path.match_indices('/')
                    .map(|(end, _)| path[..end].to_string())
            })
            .collect();
        let clashing: Vec<String> = files
            .keys()
            .filter(|p| folders.contains(*p))
            .cloned()
            .collect();
        let mut taken = Self::keys(files);
        for path in clashing {
            self.move_aside(files, &mut taken, &path);
        }
    }

    // Two names that differ only in case or accent form are one file on some systems. The one
    // that is new to this repo moves aside.
    fn name_clashes(
        &self,
        files: &mut BTreeMap<String, (u32, Oid)>,
        mine: &BTreeMap<String, (u32, Oid)>,
    ) {
        let mut by_key: HashMap<String, Vec<String>> = HashMap::new();
        for path in files.keys() {
            by_key
                .entry(Workdir::name_key(path))
                .or_default()
                .push(path.clone());
        }
        let mut moving = Vec::new();
        for mut paths in by_key.into_values().filter(|p| p.len() > 1) {
            paths.sort_by_key(|p| !mine.contains_key(p));
            moving.extend(paths.into_iter().skip(1).filter(|p| !mine.contains_key(p)));
        }
        moving.sort();
        let mut taken = Self::keys(files);
        for path in moving {
            self.move_aside(files, &mut taken, &path);
        }
    }

    fn keys(files: &BTreeMap<String, (u32, Oid)>) -> HashSet<String> {
        files.keys().map(|p| Workdir::name_key(p)).collect()
    }

    fn move_aside(
        &self,
        files: &mut BTreeMap<String, (u32, Oid)>,
        taken: &mut HashSet<String>,
        path: &str,
    ) {
        if let Some(entry) = files.remove(path) {
            let beside = ConflictNamer::name(self.workdir, taken, path, &self.device, self.seconds);
            files.insert(beside, entry);
        }
    }
}
