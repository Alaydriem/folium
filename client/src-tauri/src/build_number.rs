pub struct BuildNumber(Option<String>);

impl BuildNumber {
    // CI sets the variable to an empty text when it has no number.
    pub fn new(raw: Option<&str>) -> Self {
        Self(
            raw.map(str::trim)
                .filter(|number| !number.is_empty())
                .map(str::to_string),
        )
    }

    pub fn label(&self) -> &str {
        self.0.as_deref().unwrap_or("local")
    }
}
