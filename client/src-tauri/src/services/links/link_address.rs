use super::FileSet;

// The address of a Markdown link to a file of the repo.
pub struct LinkAddress;

impl LinkAddress {
    const IMAGES: [&'static str; 6] = ["png", "jpg", "jpeg", "gif", "webp", "svg"];
    const PAGES: [&'static str; 2] = ["html", "htm"];

    // The link for a file that is added to the note `note`. It starts at the folder of the note,
    // so it goes to that file and to no other. A picture and a page show in the note.
    pub fn link(note: &str, path: &str) -> String {
        let name = FileSet::name_of(path);
        let (stem, ending) = name.rsplit_once('.').unwrap_or((name, ""));
        let is = |endings: &[&str]| endings.iter().any(|one| ending.eq_ignore_ascii_case(one));
        let embeds = is(&Self::IMAGES) || is(&Self::PAGES);
        let (mark, label) = if embeds { ("!", stem) } else { ("", name) };
        // A label cannot hold a bracket, and a backtick would start code.
        let label = label.replace(['[', ']', '\\'], "-").replace('`', "'");
        let address = Self::relative(FileSet::folder_of(note), path);
        format!("{mark}[{label}]({})", Self::encode(&address, false))
    }

    // The way from `folder` to `path`.
    pub fn relative(folder: &str, path: &str) -> String {
        let folder: Vec<&str> = folder.split('/').filter(|part| !part.is_empty()).collect();
        let parts: Vec<&str> = path.split('/').collect();
        let shared = folder
            .iter()
            .zip(&parts[..parts.len() - 1])
            .take_while(|(a, b)| a == b)
            .count();
        let mut out = vec![".."; folder.len() - shared];
        out.extend(&parts[shared..]);
        out.join("/")
    }

    // Writes what a Markdown address cannot hold as it is. Accents stay as they are. Between `<`
    // and `>` an address may hold spaces and parentheses.
    pub fn encode(path: &str, angled: bool) -> String {
        let mut out = String::with_capacity(path.len());
        for (at, character) in path.char_indices() {
            let needed = match character {
                '%' | '#' | '<' | '>' | '[' | ']' | '`' | '|' | '\\' => true,
                // Only an `&` that could start an entity such as `&amp;`.
                '&' => path[at..].contains(';'),
                ' ' | '(' | ')' => !angled,
                other => other.is_whitespace(),
            };
            if needed {
                let mut bytes = [0; 4];
                for byte in character.encode_utf8(&mut bytes).bytes() {
                    out.push_str(&format!("%{byte:02X}"));
                }
            } else {
                out.push(character);
            }
        }
        out
    }
}
