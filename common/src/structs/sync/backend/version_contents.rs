// The bytes of one version of a note and of what it is compared with.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct VersionContents {
    // None when no version of the note is before this one.
    pub before: Option<Vec<u8>>,
    pub after: Vec<u8>,
}
