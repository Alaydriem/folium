use super::{FileSet, LinkForm, ParsedLink, Resolution};
use crate::services::files::NoteFolder;

// Finds the file that a link names.
pub struct LinkResolver<'a> {
    files: &'a FileSet,
}

impl<'a> LinkResolver<'a> {
    pub fn new(files: &'a FileSet) -> Self {
        Self { files }
    }

    pub fn resolve(&self, from: &str, link: &ParsedLink) -> Resolution {
        match link.form {
            LinkForm::Wiki => self.wiki(from, &link.target),
            LinkForm::Markdown => self.markdown(from, &link.target),
        }
    }

    // The exact path, then the longest end of the target that ends a path, down to the name alone.
    // All of it with the case as written first, then without case.
    pub fn wiki(&self, from: &str, target: &str) -> Resolution {
        let parts: Vec<&str> = target
            .split('/')
            .filter(|part| !part.is_empty() && *part != ".")
            .collect();
        let Some(name) = parts.last() else {
            return Resolution::default();
        };
        let candidates: Vec<&str> = self
            .files
            .named(name)
            .iter()
            .chain(self.files.named(&format!("{name}.md")))
            .map(String::as_str)
            .collect();

        for loose in [false, true] {
            let keys: Vec<(String, &str)> = candidates
                .iter()
                .map(|path| (Self::key(path, loose), *path))
                .collect();
            let whole = Self::key(&parts.join("/"), loose);
            for exact in [whole.clone(), format!("{whole}.md")] {
                let found = keys.iter().filter(|(key, _)| *key == exact);
                if let Some(resolution) = Self::best(from, found.map(|(_, path)| *path)) {
                    return resolution;
                }
            }
            for start in 0..parts.len() {
                let end = Self::key(&parts[start..].join("/"), loose);
                let note = format!("{end}.md");
                let found = keys
                    .iter()
                    .filter(|(key, _)| Self::ends_with(key, &end) || Self::ends_with(key, &note));
                if let Some(resolution) = Self::best(from, found.map(|(_, path)| *path)) {
                    return resolution;
                }
            }
        }
        Resolution::default()
    }

    // Where a relative address can start: the folder of the note, then the repo root, which an
    // address that starts with a dot does not mean.
    pub fn bases(from: &str, target: &str) -> [Option<String>; 2] {
        let near = Self::join(FileSet::folder_of(from), target);
        let dotted = target.starts_with("./") || target.starts_with("../");
        [near, Self::join("", target).filter(|_| !dotted)]
    }

    pub fn markdown(&self, from: &str, target: &str) -> Resolution {
        let bases = Self::bases(from, target);

        for loose in [false, true] {
            for base in bases.iter().flatten() {
                for form in [base.clone(), format!("{base}.md")] {
                    let wanted = Self::key(&form, loose);
                    let found = self
                        .files
                        .named(FileSet::name_of(&form))
                        .iter()
                        .map(String::as_str)
                        .filter(|path| Self::key(path, loose) == wanted);
                    if let Some(resolution) = Self::best(from, found) {
                        return resolution;
                    }
                }
            }
        }
        Resolution::default()
    }

    // None when the address leaves the repo.
    pub fn join(folder: &str, address: &str) -> Option<String> {
        let mut parts: Vec<&str> = folder.split('/').filter(|part| !part.is_empty()).collect();
        for part in address.split('/') {
            match part {
                "" | "." => {}
                ".." => {
                    parts.pop()?;
                }
                part => parts.push(part),
            }
        }
        (!parts.is_empty()).then(|| parts.join("/"))
    }

    fn key(path: &str, loose: bool) -> String {
        if loose {
            FileSet::loose(path)
        } else {
            FileSet::exact(path).into_owned()
        }
    }

    fn ends_with(path: &str, end: &str) -> bool {
        path.strip_suffix(end)
            .is_some_and(|before| before.is_empty() || before.ends_with('/'))
    }

    // The attachments folder of the note first, then the folder of the note, then the shortest
    // path. Equal ones are all choices.
    fn best<'p>(from: &str, found: impl Iterator<Item = &'p str>) -> Option<Resolution> {
        let folder = FileSet::folder_of(from);
        let own = FileSet::is_note(from).then(|| {
            let slash = if folder.is_empty() { "" } else { "/" };
            let name = FileSet::name_of(from);
            format!("{folder}{slash}{}/{name}", NoteFolder::ATTACHMENTS)
        });
        let ranked: Vec<((bool, bool, usize), &str)> = found
            .map(|path| {
                let depth = path.matches('/').count();
                let beside = FileSet::folder_of(path);
                let other = own.as_deref() != Some(beside);
                ((other, beside != folder, depth), path)
            })
            .collect();
        let rank = ranked.iter().map(|(rank, _)| *rank).min()?;
        let mut equal: Vec<String> = ranked
            .into_iter()
            .filter(|(other, _)| *other == rank)
            .map(|(_, path)| path.to_string())
            .collect();
        equal.sort();
        equal.dedup();
        Some(Resolution {
            path: equal.first().cloned(),
            choices: if equal.len() > 1 { equal } else { Vec::new() },
        })
    }
}
