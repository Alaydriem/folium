use std::collections::HashMap;

// The minute after a ring went out, and what waits for its end.
#[derive(Default)]
pub struct Window {
    // The devices whose ring waits, each with its person.
    pub held: HashMap<i64, i64>,
}
