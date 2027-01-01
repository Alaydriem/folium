use std::collections::HashSet;

use super::committer::Committer;

const LINE: &str = "Folium-Outside: ";

// The lines of a commit message that name the files that another program changed.
pub(crate) struct OutsideLines<'m> {
    // None when every file of the commit counts.
    named: Option<HashSet<&'m str>>,
}

impl<'m> OutsideLines<'m> {
    const MOST: usize = 200;
    const ALL: &'static str = "*";

    // Each line with a line end before it. `paths` are files of the commit.
    pub fn write(paths: &[&str]) -> String {
        // A control character could end a line and start one of its own.
        let paths: Vec<&str> = paths
            .iter()
            .copied()
            .filter(|path| *path != Self::ALL && !path.chars().any(char::is_control))
            .collect();
        let named = if paths.len() > Self::MOST {
            vec![Self::ALL]
        } else {
            paths
        };
        named.iter().map(|path| format!("\n{LINE}{path}")).collect()
    }

    // Only the last part of a message counts. A commit with no device line is of another git
    // program.
    pub fn read(message: &'m str) -> Self {
        let last: Vec<&str> = message
            .lines()
            .rev()
            .skip_while(|line| line.trim().is_empty())
            .take_while(|line| !line.trim().is_empty())
            .collect();
        let named = last.iter().any(|line| Committer::is_device_line(line));
        Self {
            named: named.then(|| {
                last.iter()
                    .filter_map(|line| line.strip_prefix(LINE))
                    .collect()
            }),
        }
    }

    pub fn names(&self, path: &str) -> bool {
        self.named
            .as_ref()
            .is_none_or(|named| named.contains(Self::ALL) || named.contains(path))
    }

    pub fn names_nothing(&self) -> bool {
        self.named.as_ref().is_some_and(HashSet::is_empty)
    }
}
