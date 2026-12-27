// What a server answers to one request.
pub struct ImageAnswer<B> {
    pub status: u16,
    pub location: Option<String>,
    pub content_type: Option<String>,
    pub body: B,
}
