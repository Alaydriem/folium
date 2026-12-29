// A person as the host sees them: a number, a day and a count.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Person {
    pub id: i64,
    pub created: i64,
    pub devices: i64,
}
