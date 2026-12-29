use sha2::{Digest, Sha256};

// The key of one device: 32 random bytes as hex.
pub struct DeviceKey(String);

impl DeviceKey {
    pub fn new() -> Result<Self, getrandom::Error> {
        let mut bytes = [0u8; 32];
        getrandom::fill(&mut bytes)?;
        Ok(Self(
            bytes.iter().map(|byte| format!("{byte:02x}")).collect(),
        ))
    }

    pub fn hash_of(key: &str) -> [u8; 32] {
        Sha256::digest(key.as_bytes()).into()
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}
