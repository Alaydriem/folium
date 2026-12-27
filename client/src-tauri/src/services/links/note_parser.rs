use std::ops::Range;

use percent_encoding::percent_decode_str;
use pulldown_cmark::{Event, LinkType, Options, Parser, Tag, TagEnd};

use super::{LinkForm, ParsedLink, Sentence};

// Finds the links of a note. Code and HTML comments hold none.
pub struct NoteParser<'a> {
    text: &'a str,
    // Code and comments, in bytes.
    excluded: Vec<Range<usize>>,
    // Each inline Markdown link or image, with the place where its text ends and its address.
    markdown: Vec<(Range<usize>, usize, String)>,
    // HTML, in bytes.
    html: Vec<Range<usize>>,
}

impl<'a> NoteParser<'a> {
    // The links of an LF text, in the order of the text.
    pub fn parse(text: &'a str) -> Vec<ParsedLink> {
        // Most notes have no link, and reading Markdown costs far more than this look.
        if !text.contains("[[") && !text.contains("](") {
            return Vec::new();
        }
        let mut parser = Self {
            text,
            excluded: Vec::new(),
            markdown: Vec::new(),
            html: Vec::new(),
        };
        parser.read_markdown();
        parser.code_tags();
        parser.merge_excluded();

        let mut links = parser.wiki_links();
        let wiki = links.len();
        for (span, text_end, address) in &parser.markdown {
            // The wiki links are in order and do not overlap, so one look finds a clash.
            let next = links[..wiki].partition_point(|link| link.span.end <= span.start);
            let clashes = next < wiki && links[next].span.start < span.end;
            if !clashes && let Some(link) = parser.markdown_link(span.clone(), *text_end, address) {
                links.push(link);
            }
        }
        links.sort_by_key(|link| link.span.start);
        parser.place(&mut links);
        links
    }

    fn read_markdown(&mut self) {
        let options = Options::ENABLE_TABLES | Options::ENABLE_FOOTNOTES;
        let mut open: Vec<(Range<usize>, usize, String)> = Vec::new();
        for (event, range) in Parser::new_ext(self.text, options).into_offset_iter() {
            if !matches!(event, Event::End(TagEnd::Link | TagEnd::Image)) {
                for (_, text_end, _) in &mut open {
                    *text_end = (*text_end).max(range.end);
                }
            }
            match event {
                Event::Code(_) | Event::Start(Tag::CodeBlock(_)) => self.excluded.push(range),
                Event::Start(Tag::HtmlBlock) | Event::InlineHtml(_) => {
                    self.comments(range.clone());
                    self.html.push(range);
                }
                Event::Start(
                    Tag::Link {
                        link_type,
                        dest_url,
                        ..
                    }
                    | Tag::Image {
                        link_type,
                        dest_url,
                        ..
                    },
                ) => {
                    // A link by reference keeps its address elsewhere, so it is not read.
                    let inline = link_type == LinkType::Inline;
                    let start =
                        range.start + usize::from(self.text[range.start..].starts_with('!'));
                    let span = if inline { start..range.end } else { 0..0 };
                    open.push((span, start + 1, dest_url.into_string()));
                }
                Event::End(TagEnd::Link | TagEnd::Image) => {
                    if let Some(link) = open.pop()
                        && !link.0.is_empty()
                    {
                        self.markdown.push(link);
                    }
                }
                _ => {}
            }
        }
    }

    fn comments(&mut self, range: Range<usize>) {
        let mut from = range.start;
        while let Some(at) = self.text[from..range.end].find("<!--") {
            let start = from + at;
            let end = self.text[start + 2..range.end]
                .find("-->")
                .map_or(range.end, |at| start + 2 + at + 3);
            self.excluded.push(start..end);
            from = end;
        }
    }

    // What stands between `<code>` or `<pre>` and its end is code too.
    fn code_tags(&mut self) {
        if self.html.is_empty() {
            return;
        }
        // Only ASCII changes, so every offset stays.
        let lower = self.text.to_ascii_lowercase();
        let mut done = 0;
        for html in &self.html {
            for (open, close) in [("<code", "</code"), ("<pre", "</pre")] {
                for (at, _) in lower[html.clone()].match_indices(open) {
                    let start = html.start + at;
                    let tag = lower[start + open.len()..]
                        .starts_with(|next: char| next == '>' || next.is_whitespace());
                    if !tag || start < done {
                        continue;
                    }
                    let end = lower[start..]
                        .find(close)
                        .map_or(html.end, |at| start + at + close.len());
                    self.excluded.push(start..end);
                    done = end;
                }
            }
        }
    }

    // In order and apart, so that one search tells whether a place is inside.
    fn merge_excluded(&mut self) {
        self.excluded.sort_by_key(|range| range.start);
        let mut merged: Vec<Range<usize>> = Vec::with_capacity(self.excluded.len());
        for range in self.excluded.drain(..) {
            match merged.last_mut() {
                Some(last) if range.start <= last.end => last.end = last.end.max(range.end),
                _ => merged.push(range),
            }
        }
        self.excluded = merged;
    }

    fn is_excluded(&self, at: usize) -> bool {
        let next = self.excluded.partition_point(|range| range.end <= at);
        self.excluded
            .get(next)
            .is_some_and(|range| range.start <= at)
    }

    fn is_escaped(&self, at: usize) -> bool {
        let before = &self.text.as_bytes()[..at];
        before
            .iter()
            .rev()
            .take_while(|byte| **byte == b'\\')
            .count()
            % 2
            == 1
    }

    fn wiki_links(&self) -> Vec<ParsedLink> {
        let mut links = Vec::new();
        let mut from = 0;
        while let Some(at) = self.text[from..].find("[[") {
            let start = from + at;
            from = start + 1;
            if self.is_excluded(start) || self.is_escaped(start) {
                continue;
            }
            let inner = start + 2;
            let Some(length) = self.text[inner..].find(['[', ']', '\n']) else {
                break;
            };
            if !self.text[inner + length..].starts_with("]]") {
                continue;
            }
            let end = inner + length + 2;
            if let Some(link) = self.wiki_link(start..end, inner..inner + length) {
                links.push(link);
                from = end;
            }
        }
        links
    }

    fn wiki_link(&self, span: Range<usize>, inner: Range<usize>) -> Option<ParsedLink> {
        let written = &self.text[inner.clone()];
        // In a table the pipe is written `\|`.
        let named = match written.split_once('|') {
            Some((named, _)) => named.strip_suffix('\\').unwrap_or(named),
            None => written,
        };
        let (target, heading) = match named.split_once('#') {
            Some((target, heading)) => (target, Some(heading)),
            None => (named, None),
        };
        let trimmed = target.trim();
        if trimmed.is_empty() || trimmed.contains("://") {
            return None;
        }
        let start = inner.start + (target.len() - target.trim_start().len());
        Some(ParsedLink {
            form: LinkForm::Wiki,
            span,
            target_span: start..start + trimmed.len(),
            target: trimmed.to_string(),
            heading: heading.map(|heading| heading.trim().to_string()),
            angled: false,
            start: 0,
            end: 0,
            sentence: String::new(),
        })
    }

    // None for an address that is not a relative path to a file.
    fn markdown_link(
        &self,
        span: Range<usize>,
        text_end: usize,
        address: &str,
    ) -> Option<ParsedLink> {
        if self.is_excluded(span.start) {
            return None;
        }
        let text_end = text_end.min(span.end);
        let open = text_end + self.text[text_end..span.end].find("](")? + 2;
        let rest = &self.text[open..span.end];
        let mut start = open + (rest.len() - rest.trim_start().len());
        let written = &self.text[start..span.end];
        let angled = written.starts_with('<');
        let length = if angled {
            start += 1;
            written[1..].find('>')?
        } else {
            let mut depth = 0;
            written
                .char_indices()
                .find(|(_, character)| {
                    match character {
                        '(' => depth += 1,
                        ')' if depth == 0 => return true,
                        ')' => depth -= 1,
                        _ => {}
                    }
                    character.is_whitespace()
                })
                .map_or(written.len(), |(at, _)| at)
        };
        let written = &self.text[start..start + length];
        // The address as Markdown reads it, with escapes and entities taken care of.
        let (path, heading) = match address.split_once('#') {
            Some((path, heading)) => (path, Some(heading)),
            None => (address, None),
        };
        // The `#` of an entity such as `&#38;` starts no heading.
        let named = heading
            .and_then(|_| {
                written
                    .match_indices('#')
                    .find(|(at, _)| !written[..*at].ends_with('&'))
            })
            .map_or(written.len(), |(at, _)| at);
        let scheme = path
            .split('/')
            .next()
            .is_some_and(|part| part.contains(':'));
        if path.is_empty() || scheme || path.starts_with('/') {
            return None;
        }
        Some(ParsedLink {
            form: LinkForm::Markdown,
            span,
            target_span: start..start + named,
            target: percent_decode_str(path).decode_utf8_lossy().into_owned(),
            heading: heading.map(str::to_string),
            angled,
            start: 0,
            end: 0,
            sentence: String::new(),
        })
    }

    // Fills in the offsets and the sentences of links that are in the order of the text.
    fn place(&self, links: &mut [ParsedLink]) {
        let mut byte = 0;
        let mut units = 0;
        for link in links {
            units += self.text[byte..link.span.start].encode_utf16().count() as u32;
            byte = link.span.start;
            link.start = units;
            link.end = units + self.text[link.span.clone()].encode_utf16().count() as u32;
            let sentence = Sentence::around(self.text, link.span.clone());
            link.sentence = self.text[sentence].to_string();
        }
    }
}
