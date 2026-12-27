// `ts`, `level`, `target` and `msg` are the keys of every log line.
const RESERVED: &[&str] = &["ts", "level", "target", "msg"];

const DECLARED: &[&str] = &["repo_id", "path", "error", "count", "duration_ms"];

pub struct Vocabulary;

impl Vocabulary {
    pub fn declared() -> &'static [&'static str] {
        DECLARED
    }

    pub fn is_reserved(key: &str) -> bool {
        RESERVED.contains(&key)
    }
}
