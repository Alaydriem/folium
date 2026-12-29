// The entry of the system that starts Folium at a sign-in.
pub trait LoginItem {
    // False too when the person switched the entry off in the system.
    fn is_on(&self) -> Result<bool, anyhow::Error>;
    // On writes the entry anew, so that it names the program that runs.
    fn set(&self, on: bool) -> Result<(), anyhow::Error>;
}
