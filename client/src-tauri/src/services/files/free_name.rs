// The names to try for a new entry: the name itself, then with a number.
pub struct FreeName {
    stem: String,
    // With its dot, or empty.
    end: String,
}

impl FreeName {
    pub fn file(name: &str) -> Self {
        match name.rfind('.') {
            Some(dot) if dot > 0 => Self {
                stem: name[..dot].to_string(),
                end: name[dot..].to_string(),
            },
            _ => Self::folder(name),
        }
    }

    pub fn folder(name: &str) -> Self {
        Self {
            stem: name.to_string(),
            end: String::new(),
        }
    }

    pub fn candidates(&self) -> impl Iterator<Item = String> + '_ {
        (1..10_000).map(|number| match number {
            1 => format!("{}{}", self.stem, self.end),
            _ => format!("{} {number}{}", self.stem, self.end),
        })
    }
}
