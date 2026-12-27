// Where a link goes.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Resolution {
    // None when no file matches.
    pub path: Option<String>,
    // The equal matches, when there is more than one.
    pub choices: Vec<String>,
}
