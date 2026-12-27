use super::{FileSet, LinkForm, LinkResolver, RepoIndex};

// Whether a new file may take a name, so that every link of the repo keeps its file.
pub struct NameClaim;

impl NameClaim {
    // True when a new file at `path` could take over a link that leads to a file now. Without an
    // index that knows every link, any other file of that name counts.
    pub fn taken(index: Option<&RepoIndex>, files: &FileSet, path: &str) -> bool {
        let name = FileSet::name_of(path);
        let Some(index) = index.filter(|index| !index.failed() && index.skipped().is_empty())
        else {
            return files.named(name).iter().any(|other| other != path);
        };
        let links = index.links_naming(name);
        if links.is_empty() {
            return false;
        }
        let mut after = files.clone();
        after.insert(path.to_string());
        links.iter().any(|(from, stored)| {
            let link = &stored.link;
            let old = LinkResolver::new(files).resolve(from, link);
            let Some(old_path) = old.path.as_deref() else {
                return false;
            };
            // A name alone can lead to any file of that name after a later move.
            let bare = link.form == LinkForm::Wiki && !link.target.trim_matches('/').contains('/');
            if bare && old_path != path {
                return true;
            }
            let new = LinkResolver::new(&after).resolve(from, link);
            new.path != old.path || new.choices != old.choices
        })
    }
}
