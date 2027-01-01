// What a waiting report is, and so which service gets it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BoxKind {
    Crash,
    Usage,
}

impl BoxKind {
    pub(crate) fn extension(self) -> &'static str {
        match self {
            Self::Crash => "crash",
            Self::Usage => "usage",
        }
    }

    pub(crate) fn of(extension: &str) -> Option<Self> {
        [Self::Crash, Self::Usage]
            .into_iter()
            .find(|kind| kind.extension() == extension)
    }
}
