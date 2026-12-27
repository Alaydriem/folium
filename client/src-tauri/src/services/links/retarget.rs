use super::{
    FileSet, LinkAddress, LinkForm, LinkResolver, LinkWriter, NoteParser, ParsedLink, Resolution,
};
use crate::services::files::EntryMove;

// What the links of a repo must say after files or folders move.
pub struct Retarget {
    before: FileSet,
    after: FileSet,
    moves: Vec<EntryMove>,
}

impl Retarget {
    pub fn new(files: &FileSet, moves: Vec<EntryMove>) -> Self {
        let mut after = files.clone();
        // All go out before one comes in, so that no move takes what another one brought.
        let gone: Vec<String> = moves
            .iter()
            .flat_map(|step| after.remove(step.from.as_str()))
            .collect();
        let mut retarget = Self {
            before: files.clone(),
            after: FileSet::new(),
            moves,
        };
        for path in gone {
            after.insert(retarget.moved(&path));
        }
        retarget.after = after;
        retarget
    }

    // Where a file is after the move.
    pub fn moved(&self, path: &str) -> String {
        self.moves
            .iter()
            .find_map(|step| {
                let rest = path.strip_prefix(step.from.as_str())?;
                (rest.is_empty() || rest.starts_with('/')).then(|| format!("{}{rest}", step.to))
            })
            .unwrap_or_else(|| path.to_string())
    }

    // The new text for the target of a link in the note `note`, when the old text would no longer
    // say what it said. `text` is the text of the note. Every text given back has been read again
    // and goes to the same file as before.
    pub fn target(
        &self,
        note: &str,
        link: &ParsedLink,
        text: &str,
    ) -> Result<Option<String>, anyhow::Error> {
        let old = LinkResolver::new(&self.before).resolve(note, link);
        let Some(old_path) = old.path.clone() else {
            return Ok(None);
        };
        let new = self.moved(&old_path);
        let note_after = self.moved(note);
        let now = LinkResolver::new(&self.after).resolve(&note_after, link);

        // A text that named more of the old path than it names of the new one is out of date.
        let style = |path: &str| Self::style(&link.target, path);
        let stale = old_path != new
            && [false, true].into_iter().any(|loose| {
                Self::common(&link.target, &style(&new), loose)
                    < Self::common(&link.target, &style(&old_path), loose)
            });
        if !stale && Self::same(&old, &now, &new) {
            return Ok(None);
        }

        let candidates = match link.form {
            LinkForm::Wiki => self.wiki(&note_after, &link.target, &old_path, &new),
            LinkForm::Markdown => self
                .markdown(note, &note_after, &link.target, &old_path, &new)
                .into_iter()
                .map(|path| LinkAddress::encode(&path, link.angled))
                .collect(),
        };
        let raw = &text[link.span.clone()];
        let at = link.target_span.start - link.span.start..link.target_span.end - link.span.start;
        let read_back = |candidate: &str| {
            let after = format!("{}{candidate}{}", &raw[..at.start], &raw[at.end..]);
            let links = NoteParser::parse(&after);
            // A link around a picture reads as two, and the whole one is this link.
            links
                .iter()
                .find(|found| found.span == (0..after.len()))
                .map(|found| LinkResolver::new(&self.after).resolve(&note_after, found))
        };
        // First a text that no other file answers to, if the old one was such a text.
        let found = candidates
            .iter()
            .find(|candidate| {
                read_back(candidate).is_some_and(|found| Self::same(&old, &found, &new))
            })
            .or_else(|| {
                candidates.iter().find(|candidate| {
                    read_back(candidate).is_some_and(|found| found.path.as_ref() == Some(&new))
                })
            });
        match found {
            Some(found) if *found != text[link.target_span.clone()] => Ok(Some(found.clone())),
            Some(_) => Ok(None),
            None if link.form == LinkForm::Wiki && !LinkWriter::holds(&new) => anyhow::bail!(
                "a [[ ]] link in {note} goes to it, and such a link cannot hold a name with #, [, ] or |"
            ),
            None => anyhow::bail!(
                "the link {raw} in {note} cannot be written so that it goes to the same file"
            ),
        }
    }

    // It goes to the file, and it did not get a choice that it did not have.
    fn same(old: &Resolution, now: &Resolution, new: &str) -> bool {
        now.path.as_deref() == Some(new) && (now.choices.is_empty() || !old.choices.is_empty())
    }

    // `path` written the way `target` is: with `.md` or without.
    fn style(target: &str, path: &str) -> String {
        if FileSet::is_note(target) {
            path.to_string()
        } else {
            FileSet::without_md(path).to_string()
        }
    }

    // How many parts at the end of two paths are the same, with or without case.
    fn common(a: &str, b: &str, loose: bool) -> usize {
        a.rsplit('/')
            .zip(b.rsplit('/'))
            .take_while(|(a, b)| {
                if loose {
                    FileSet::loose(a) == FileSet::loose(b)
                } else {
                    FileSet::exact(a) == FileSet::exact(b)
                }
            })
            .count()
    }

    // Keeps a short name short and a path a path, the best text first.
    fn wiki(&self, note: &str, target: &str, old: &str, new: &str) -> Vec<String> {
        let root = if target.starts_with('/') { "/" } else { "" };
        let extension = if FileSet::is_note(target) && FileSet::is_note(new) {
            &new[FileSet::without_md(new).len()..]
        } else {
            ""
        };
        let written: Vec<&str> = FileSet::without_md(target.trim_start_matches('/'))
            .split('/')
            .collect();
        let new_parts: Vec<&str> = FileSet::without_md(new).split('/').collect();

        let mut candidates = Vec::new();
        if written.len() == 1 {
            candidates.push(LinkWriter::new(&self.after).shortest(note, new));
        } else {
            let old_name = FileSet::without_md(old);
            let same = Self::common(&written.join("/"), old_name, true);
            // A path from above the repo root, as in a book that was one folder of a larger one,
            // keeps its first parts.
            if same == old_name.split('/').count() {
                let mut parts = written[..written.len() - same].to_vec();
                parts.extend(&new_parts);
                candidates.push(parts.join("/"));
            }
            let length = written.len().min(new_parts.len());
            for start in (0..=new_parts.len() - length).rev() {
                candidates.push(new_parts[start..].join("/"));
            }
        }
        candidates.push(new_parts.join("/"));

        candidates
            .into_iter()
            .map(|candidate| format!("{root}{candidate}{extension}"))
            .filter(|candidate| LinkWriter::holds(candidate))
            .collect()
    }

    // From the repo root first when the old address was, else from the folder of the note first.
    fn markdown(
        &self,
        note: &str,
        note_after: &str,
        target: &str,
        old: &str,
        new: &str,
    ) -> Vec<String> {
        let near = LinkResolver::join(FileSet::folder_of(note), target);
        let is_near = near.is_some_and(|near| {
            let near = FileSet::loose(&near);
            let old = FileSet::loose(old);
            near == old || format!("{near}.md") == old
        });
        let mut relative = LinkAddress::relative(FileSet::folder_of(note_after), new);
        if target.starts_with("./") && !relative.starts_with("../") {
            relative = format!("./{relative}");
        }
        let mut paths = vec![relative, new.to_string()];
        if !is_near {
            paths.reverse();
        }
        paths
            .into_iter()
            .map(|path| Self::style(target, &path))
            .collect()
    }
}
