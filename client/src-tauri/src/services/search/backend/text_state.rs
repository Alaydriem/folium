// Whether the index of the search database holds the text of a file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextState {
    Indexed = 1,
    // The file is found by its name only.
    NameOnly = 2,
}
