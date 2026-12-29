use super::TextFold;

// The words of a query, without case and accents. Each of them must be found.
pub struct SearchWords {
    words: Vec<String>,
}

impl SearchWords {
    // A quote with no partner is an ordinary letter.
    pub fn new(query: &str) -> Self {
        let mut words = Self { words: Vec::new() };
        let mut rest = query;
        while let Some((before, after)) = rest.split_once('"') {
            let Some((quoted, next)) = after.split_once('"') else {
                break;
            };
            words.split(before);
            if !quoted.trim().is_empty() {
                words.take(quoted);
            }
            rest = next;
        }
        words.split(rest);
        words
    }

    pub fn words(&self) -> &[String] {
        &self.words
    }

    pub fn is_empty(&self) -> bool {
        self.words.is_empty()
    }

    fn split(&mut self, text: &str) {
        for word in text.split_whitespace() {
            self.take(word);
        }
    }

    fn take(&mut self, word: &str) {
        let word = TextFold::fold(word);
        // A word of accents alone folds to nothing, which every text would hold.
        if !word.is_empty() {
            self.words.push(word);
        }
    }
}
