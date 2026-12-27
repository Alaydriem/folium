use std::collections::{BTreeMap, HashSet};

use common::structs::{GraphData, GraphEdge, GraphNode, Link};

use crate::services::links::{ChoiceFinder, FileSet, LinkResolver, RepoIndex};

// The notes of a repo and the lines between them. Only a link makes a line, and two notes have one
// line however many links they have. Which folders and lone notes show is for the page.
pub struct GraphBuilder<'a> {
    index: &'a RepoIndex,
}

impl<'a> GraphBuilder<'a> {
    pub fn new(index: &'a RepoIndex) -> Self {
        Self { index }
    }

    pub fn build(&self) -> GraphData {
        let resolver = LinkResolver::new(self.index.files());
        let paths = self.index.notes();
        let notes: HashSet<&str> = paths.iter().map(String::as_str).collect();
        let mut lines: BTreeMap<(String, String), Vec<Link>> = BTreeMap::new();
        for links in self.index.all_links() {
            for (from, link) in &links {
                let Some(to) = resolver.resolve(from, &link.link).path else {
                    continue;
                };
                if to == *from || !notes.contains(to.as_str()) {
                    continue;
                }
                let ends = if *from < to {
                    (from.clone(), to)
                } else {
                    (to, from.clone())
                };
                lines
                    .entry(ends)
                    .or_default()
                    .push(self.index.link(from, link));
            }
        }

        let mut counts: BTreeMap<&str, u32> = BTreeMap::new();
        for (a, b) in lines.keys() {
            *counts.entry(a).or_default() += 1;
            *counts.entry(b).or_default() += 1;
        }
        let nodes = paths
            .iter()
            .map(|path| GraphNode {
                path: path.to_string(),
                title: ChoiceFinder::title(path).to_string(),
                folder: FileSet::folder_of(path).to_string(),
                links: counts.get(path.as_str()).copied().unwrap_or(0),
            })
            .collect();
        let edges = lines
            .into_iter()
            .map(|((a, b), links)| GraphEdge { a, b, links })
            .collect();
        GraphData { nodes, edges }
    }
}
