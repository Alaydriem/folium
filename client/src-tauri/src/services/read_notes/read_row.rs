// What is kept about one file of a notebook.
#[derive(Debug, Clone, Default)]
pub(super) struct ReadRow {
    // Size and time of the file when Folium last looked at it.
    pub stamp: Option<(u64, i64)>,
    // When another program changed the note since it was last read, in milliseconds.
    pub flagged_ms: Option<u64>,
    // True while no commit has named the change of another program.
    pub unsent: bool,
    // The text of the note as it was last read.
    pub copy: Option<Vec<u8>>,
}
