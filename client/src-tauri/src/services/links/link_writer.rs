use super::{FileSet, LinkResolver};

// Writes the text that names a file in a link.
pub struct LinkWriter<'a> {
    files: &'a FileSet,
}

impl<'a> LinkWriter<'a> {
    pub fn new(files: &'a FileSet) -> Self {
        Self { files }
    }

    // The fewest parts of the path that find this file and no other from the note `from`.
    pub fn shortest(&self, from: &str, path: &str) -> String {
        let written = FileSet::without_md(path);
        let parts: Vec<&str> = written.split('/').collect();
        let resolver = LinkResolver::new(self.files);
        (0..parts.len())
            .rev()
            .map(|start| parts[start..].join("/"))
            .find(|target| {
                let found = resolver.wiki(from, target);
                found.path.as_deref() == Some(path) && found.choices.is_empty()
            })
            .unwrap_or_else(|| written.to_string())
    }

    // Whether `[[target]]` can hold this text.
    pub fn holds(target: &str) -> bool {
        !target.contains(['[', ']', '|', '#', '\n'])
    }
}
