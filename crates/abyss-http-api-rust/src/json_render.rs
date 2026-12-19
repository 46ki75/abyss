use std::collections::BTreeMap;

use nia::{RichText, convert_rich_texts, elmethis::Component};
use serde::Serialize;

/// A resolved Elmethis block with references into a flat JSON Render spec.
#[derive(Serialize)]
pub(crate) struct Element {
    #[serde(flatten)]
    component: Component,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) children: Option<Vec<String>>,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub(crate) slots: BTreeMap<&'static str, Vec<String>>,
}

impl Element {
    pub(crate) fn leaf(component: Component) -> Self {
        Self {
            component,
            children: None,
            slots: BTreeMap::new(),
        }
    }

    pub(crate) fn parent(component: Component, children: Vec<String>) -> Self {
        Self {
            children: Some(children),
            ..Self::leaf(component)
        }
    }
}

/// Insert the runs and return their container. Group keys use the starting run index.
pub(crate) fn text_block(
    component: Component,
    runs: &[RichText],
    mut insert: impl FnMut(usize, Element) -> String,
) -> Element {
    let mut inline = Vec::new();
    let mut blocks = Vec::new();
    let mut start = 0;
    for (index, run) in convert_rich_texts(runs).into_iter().enumerate() {
        // Katex renders a div that closes a paragraph. Keep adjacent inline runs
        // together so the Row's flex gap never splits a word.
        if matches!(run, Component::Katex(_)) {
            if !inline.is_empty() {
                blocks.push(insert(
                    start,
                    Element::parent(component.clone(), std::mem::take(&mut inline)),
                ));
            }
            blocks.push(insert(index, Element::leaf(run)));
            start = index + 1;
        } else {
            inline.push(insert(index, Element::leaf(run)));
        }
    }
    if blocks.is_empty() {
        return Element::parent(component, inline);
    }
    if !inline.is_empty() {
        blocks.push(insert(start, Element::parent(component, inline)));
    }
    Element::parent(Component::Row(Default::default()), blocks)
}
