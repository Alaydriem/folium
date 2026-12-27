use std::fmt;

#[derive(Clone, PartialEq, Eq)]
pub struct Author {
    pub name: String,
    pub email: String,
}

// Written by hand: the name and the email address may not reach a log.
impl fmt::Debug for Author {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Author").finish_non_exhaustive()
    }
}
