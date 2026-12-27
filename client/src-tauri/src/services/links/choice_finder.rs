use common::structs::LinkChoice;

use super::{FileSet, LinkWriter};
use crate::services::search::TextFold;

// The files that the link picker offers for what was typed.
pub struct ChoiceFinder<'a> {
    files: &'a FileSet,
}

impl<'a> ChoiceFinder<'a> {
    const MOST: usize = 20;

    pub fn new(files: &'a FileSet) -> Self {
        Self { files }
    }

    // Names that start with the query, then names that hold it, then paths that hold it. Notes
    // come before other files, and the folder of the note before other folders.
    pub fn find(&self, query: &str, from: &str) -> Vec<LinkChoice> {
        let wanted = TextFold::fold(query);
        let folder = FileSet::folder_of(from);
        let mut found: Vec<_> = self
            .files
            .paths()
            .filter(|path| *path != from)
            .filter_map(|path| {
                let title = Self::title(path);
                let name = TextFold::fold(title);
                let rank = if name.starts_with(&wanted) {
                    0
                } else if name.contains(&wanted) {
                    1
                } else if TextFold::fold(path).contains(&wanted) {
                    2
                } else {
                    return None;
                };
                let key = (
                    rank,
                    !FileSet::is_note(path),
                    FileSet::folder_of(path) != folder,
                    path.matches('/').count(),
                    name,
                );
                Some((key, path))
            })
            .collect();
        found.sort();

        let writer = LinkWriter::new(self.files);
        found
            .into_iter()
            .map(|(_, path)| path)
            .filter_map(|path| {
                let target = writer.shortest(from, path);
                LinkWriter::holds(&target).then(|| LinkChoice {
                    path: path.to_string(),
                    title: Self::title(path).to_string(),
                    insert: format!("[[{target}]]"),
                    folder: FileSet::folder_of(path).to_string(),
                })
            })
            .take(Self::MOST)
            .collect()
    }

    // The name of a note without `.md`, and of another file as it is.
    pub fn title(path: &str) -> &str {
        FileSet::without_md(FileSet::name_of(path))
    }
}
