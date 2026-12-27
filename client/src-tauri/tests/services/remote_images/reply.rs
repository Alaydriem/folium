// What the pretend server answers.
#[derive(Clone)]
pub enum Reply {
    Image(&'static str, Vec<Vec<u8>>),
    Move(u16, &'static str),
    Status(u16),
    Stall,
}
