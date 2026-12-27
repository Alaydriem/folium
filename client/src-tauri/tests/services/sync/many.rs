use super::git::sandbox::Sandbox;
use super::world::World;

// Forty notes in two folders, among a hundred other files.
pub struct Many;

impl Many {
    pub fn names() -> Vec<String> {
        (0..40)
            .map(|i| format!("{}/n{i:02}.md", if i < 30 { "Books" } else { "Plans" }))
            .collect()
    }

    pub fn world(sandbox: &Sandbox) -> World<'_> {
        let names = Self::names();
        let texts: Vec<String> = (0..40).map(|i| format!("note number {i}\n")).collect();
        let filler: Vec<String> = (0..100).map(|i| format!("Other/f{i:03}.md")).collect();
        let mut files: Vec<(&str, &[u8])> = names
            .iter()
            .zip(&texts)
            .map(|(name, text)| (name.as_str(), text.as_bytes()))
            .collect();
        files.extend(filler.iter().map(|name| (name.as_str(), name.as_bytes())));
        World::new(sandbox, &files)
    }
}
