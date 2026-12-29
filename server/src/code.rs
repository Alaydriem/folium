use sha2::{Digest, Sha256};

// An invite code or a device code: 12 characters of 32, so 60 bits of chance.
pub struct Code(String);

impl Code {
    // No I, L, O or U, so that nothing is read wrong.
    const ALPHABET: &[u8; 32] = b"0123456789ABCDEFGHJKMNPQRSTVWXYZ";
    const LENGTH: usize = 12;

    pub fn new() -> Result<Self, getrandom::Error> {
        let mut bytes = [0u8; Self::LENGTH];
        getrandom::fill(&mut bytes)?;
        Ok(Self(
            bytes
                .iter()
                .map(|byte| Self::ALPHABET[usize::from(byte & 31)] as char)
                .collect(),
        ))
    }

    // What a person typed, with any case, spaces and dashes.
    pub fn parse(typed: &str) -> Option<Self> {
        let code: String = typed
            .chars()
            .filter(|c| *c != '-' && !c.is_whitespace())
            .map(|c| match c.to_ascii_uppercase() {
                'O' => '0',
                'I' | 'L' => '1',
                other => other,
            })
            .collect();
        let known = code.bytes().all(|byte| Self::ALPHABET.contains(&byte));
        (code.len() == Self::LENGTH && known).then_some(Self(code))
    }

    pub fn hash(&self) -> [u8; 32] {
        Sha256::digest(self.0.as_bytes()).into()
    }
}

impl std::fmt::Display for Code {
    fn fmt(&self, formatter: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            formatter,
            "{}-{}-{}",
            &self.0[..4],
            &self.0[4..8],
            &self.0[8..]
        )
    }
}
