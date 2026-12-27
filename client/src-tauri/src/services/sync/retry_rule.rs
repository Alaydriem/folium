// Whether a sync that did not send everything is worth another try with no person there.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum RetryRule {
    // It can work later as it is.
    Later,
    // An unknown fault: it gets a few tries in a row.
    Counted,
    // Only the person can change it.
    Person,
}
