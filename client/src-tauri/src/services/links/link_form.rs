// How a link is written.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkForm {
    // `[[target]]`
    Wiki,
    // `[text](target)`
    Markdown,
}
