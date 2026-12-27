// Whether the search index knows the text of a file. A search reads the file itself in every state
// but `Indexed`, so no state gives a wrong answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TextState {
    Waiting = 0,
    Indexed = 1,
    // Too large, or it could not be read.
    Left = 2,
}
