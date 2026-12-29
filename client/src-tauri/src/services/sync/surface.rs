// How the person has Folium, which says how often it looks for something new.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Surface {
    // A computer with its window, also a minimized one.
    Open,
    // A computer whose window is closed to the icon by the clock.
    Hidden,
    // A phone with Folium on the screen.
    Phone,
}
