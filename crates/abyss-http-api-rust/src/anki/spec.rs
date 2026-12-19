use std::collections::BTreeMap;

use nia::{
    BlockKind, BlockTree, ChildBlock, Color, FileSource, Icon, Media, Mention, RichText,
    RichTextKind, convert_rich_texts,
    elmethis::{self, Component, HeadingLevel, ListStyle, NonEmptyString, NotionCalloutIcon},
};
use reqwest::Url;
use serde::Serialize;
use utoipa::ToSchema;

use crate::json_render::{Element, text_block};

#[cfg(test)]
mod tests;

/// Independent Elmethis JSON Render specs, each rooted at a Column.
#[derive(Serialize, ToSchema)]
pub(super) struct AnkiBlocks {
    front: AnkiSpec,
    back: AnkiSpec,
    explanation: AnkiSpec,
}

impl AnkiBlocks {
    pub(super) fn fits_renderer(&self) -> bool {
        [&self.front, &self.back, &self.explanation]
            .into_iter()
            .all(|spec| spec.fits_renderer(spec.root, 0))
    }
}

#[derive(Serialize, ToSchema)]
struct AnkiSpec {
    root: &'static str,
    #[schema(value_type = BTreeMap<String, AnkiElement>)]
    elements: BTreeMap<String, Element>,
}

#[expect(
    dead_code,
    reason = "Nia serializes components but does not implement ToSchema"
)]
#[derive(ToSchema)]
struct AnkiElement {
    r#type: String,
    /// Literal properties for this Elmethis block type.
    #[schema(additional_properties)]
    props: BTreeMap<String, serde_json::Value>,
    #[schema(required = false)]
    children: Vec<String>,
    #[schema(required = false)]
    slots: BTreeMap<String, Vec<String>>,
}

pub(super) fn sections(tree: &BlockTree) -> AnkiBlocks {
    let (mut front, mut back, mut explanation) = (Vec::new(), Vec::new(), Vec::new());
    let mut current = &mut front;
    for group in sibling_groups(tree.children(tree.root_id())) {
        let first = &group[0];
        current = match marker(first).as_str() {
            "front" => &mut front,
            "back" => &mut back,
            "explanation" => &mut explanation,
            _ => {
                current.push(group);
                continue;
            }
        };
        // Only the marker itself disappears. Its children are content, not markers.
        current.extend(sibling_groups(tree.children(first.id())));
    }
    AnkiBlocks {
        front: AnkiSpec::new(tree, front),
        back: AnkiSpec::new(tree, back),
        explanation: AnkiSpec::new(tree, explanation),
    }
}

fn marker(child: &ChildBlock) -> String {
    let BlockKind::Heading1 { heading_1 } = kind(child) else {
        return String::new();
    };
    // The original splitter reads only RichText, which included equations
    // but not links or custom emoji. Inspect the runs before converting to Katex.
    let text: String = heading_1
        .rich_text
        .iter()
        .filter(|run| run.href.is_none())
        .filter_map(|run| match &run.kind {
            RichTextKind::Mention {
                mention: Mention::CustomEmoji { .. },
            } => None,
            RichTextKind::Equation { equation } => Some(equation.expression.as_str()),
            _ => Some(run.plain_text.as_str()),
        })
        .collect();
    // JavaScript trim() treats the BOM as whitespace, but not U+0085.
    text.trim_matches(|c: char| c == '\u{feff}' || (c != '\u{85}' && c.is_whitespace()))
        .to_ascii_lowercase()
}

// Group before splitting sections: returning to a section starts a new list.
fn sibling_groups(children: &[ChildBlock]) -> impl Iterator<Item = &[ChildBlock]> {
    children.chunk_by(|left, right| {
        list_style(left).is_some_and(|style| list_style(right) == Some(style))
    })
}

fn kind(child: &ChildBlock) -> &BlockKind {
    child
        .block()
        .map_or(&BlockKind::Unknown, |block| &block.kind)
}

impl AnkiSpec {
    // @elmethis/solid-json-render omits nodes with 64 or more ancestors.
    // Count the rendered hierarchy, including generated wrappers and named slots.
    fn fits_renderer(&self, id: &str, ancestors: usize) -> bool {
        if ancestors >= 64 {
            return false;
        }
        let element = &self.elements[id];
        element
            .children
            .iter()
            .chain(element.slots.values())
            .flatten()
            .all(|child| self.fits_renderer(child, ancestors + 1))
    }

    fn new(tree: &BlockTree, groups: Vec<&[ChildBlock]>) -> Self {
        let mut spec = Self {
            root: "root",
            elements: BTreeMap::new(),
        };
        let blocks = groups
            .into_iter()
            .map(|group| spec.group(tree, group))
            .collect();
        spec.elements.insert(
            spec.root.into(),
            Element::parent(Component::Column(Default::default()), blocks),
        );
        spec
    }

    fn insert(&mut self, id: String, element: Element) -> String {
        self.elements.insert(id.clone(), element);
        id
    }

    fn generated(&mut self, element: Element) -> String {
        self.insert(format!(":{}", self.elements.len()), element)
    }

    fn group(&mut self, tree: &BlockTree, group: &[ChildBlock]) -> String {
        let Some(style) = list_style(&group[0]) else {
            return self.block(tree, &group[0]);
        };
        let items = group.iter().map(|item| self.block(tree, item)).collect();
        self.generated(Element::parent(
            Component::List(elmethis::ListProps { style: Some(style) }),
            items,
        ))
    }

    fn block(&mut self, tree: &BlockTree, child: &ChildBlock) -> String {
        let element = match kind(child) {
            BlockKind::ChildPage { child_page: page }
            | BlockKind::ChildDatabase {
                child_database: page,
            } => {
                let url = format!("https://www.notion.so/{}", child.id().replace('-', ""));
                Element::leaf(
                    bookmark_link(&url, Some(page.title.clone()))
                        .unwrap_or_else(|| title(&page.title)),
                )
            }
            BlockKind::Tab => self.tabs(tree, tree.children(child.id())),
            kind => {
                let nested = self.children(tree, child);
                self.element(kind, nested)
            }
        };
        self.insert_block(child, element)
    }

    fn children(&mut self, tree: &BlockTree, child: &ChildBlock) -> Vec<String> {
        sibling_groups(tree.children(child.id()))
            .map(|group| self.group(tree, group))
            .collect()
    }

    fn tabs(&mut self, tree: &BlockTree, children: &[ChildBlock]) -> Element {
        let mut labels = Vec::new();
        let mut panels = Vec::new();
        for child in children {
            // A direct paragraph holds the label; its children form the panel.
            let BlockKind::Paragraph { paragraph } = kind(child) else {
                continue;
            };
            let value = panels.len().to_string();
            let runs = self.inline(&paragraph.rich_text);
            labels.push(self.generated(Element::parent(
                Component::ContentTabLabel(elmethis::ContentTabLabelProps {
                    value: value.clone(),
                    text: None,
                }),
                runs,
            )));
            let contents = self.children(tree, child);
            panels.push(self.insert_block(
                child,
                Element::parent(
                    Component::ContentTab(elmethis::ContentTabProps { value, text: None }),
                    contents,
                ),
            ));
        }
        let mut tabs = Element::parent(Component::ContentTabs(Default::default()), panels);
        tabs.slots.insert("labels", labels);
        tabs
    }

    fn insert_block(&mut self, child: &ChildBlock, element: Element) -> String {
        // Notion IDs are normally UUIDs. Keep the root and generated keys disjoint
        // even for opaque IDs accepted by BlockTree.
        let id = match child.id() {
            id if id.starts_with(':') || matches!(id, "root" | "__proto__") => {
                format!(":block:{id}")
            }
            id => id.to_owned(),
        };
        self.insert(id, element)
    }

    fn inline(&mut self, runs: &[RichText]) -> Vec<String> {
        convert_rich_texts(runs)
            .into_iter()
            .map(|run| self.generated(Element::leaf(run)))
            .collect()
    }

    fn text_block(&mut self, component: Component, runs: &[RichText]) -> Element {
        text_block(component, runs, |_, element| self.generated(element))
    }

    fn element(&mut self, kind: &BlockKind, mut nested: Vec<String>) -> Element {
        use BlockKind::*;
        let body = match kind {
            Paragraph { paragraph } => self.text_block(
                Component::Paragraph(paragraph_props(paragraph.color)),
                &paragraph.rich_text,
            ),
            Heading1 { heading_1 } => return self.heading(HeadingLevel::Level1, heading_1, nested),
            Heading2 { heading_2 } => return self.heading(HeadingLevel::Level2, heading_2, nested),
            Heading3 { heading_3 } => return self.heading(HeadingLevel::Level3, heading_3, nested),
            Heading4 { heading_4 } => return self.heading(HeadingLevel::Level4, heading_4, nested),
            BulletedListItem { bulleted_list_item } => {
                return self.with_text(
                    Component::ListItem(Default::default()),
                    &bulleted_list_item.rich_text,
                    nested,
                );
            }
            NumberedListItem { numbered_list_item } => {
                return self.with_text(
                    Component::ListItem(Default::default()),
                    &numbered_list_item.rich_text,
                    nested,
                );
            }
            Quote { quote } => {
                return self.with_text(
                    Component::BlockQuote(Default::default()),
                    &quote.rich_text,
                    nested,
                );
            }
            Callout { callout } => {
                return self.with_text(
                    Component::NotionCallout(callout_props(callout)),
                    &callout.rich_text,
                    nested,
                );
            }
            Toggle { toggle } => return disclosure(self.inline(&toggle.rich_text), nested),
            ToDo { to_do } => {
                // Elmethis ToDo accepts only a plain label. Keep the original
                // read-only marker and list structure so links remain usable.
                let marker = self.generated(Element::leaf(Component::RichText(
                    elmethis::RichTextProps {
                        text: if to_do.checked { "☑ " } else { "☐ " }.into(),
                        decoration: None,
                        color: None,
                        background_color: None,
                        ruby: None,
                    },
                )));
                let mut children = vec![marker];
                children.extend(self.inline(&to_do.rich_text));
                children.extend(nested);
                return Element::parent(Component::ListItem(Default::default()), children);
            }
            Table { table } => {
                // Elmethis uses the header slot for column headings and the
                // hasColumnHeader prop to promote the first cell of body rows.
                let mut element = Element::leaf(Component::Table(elmethis::TableProps {
                    has_column_header: Some(table.has_row_header),
                    caption: None,
                }));
                if table.has_column_header && !nested.is_empty() {
                    element.slots.insert("header", vec![nested.remove(0)]);
                }
                element.children = Some(nested);
                return element;
            }
            TableRow { table_row } => {
                let cells = table_row
                    .cells
                    .iter()
                    .map(|cell| {
                        let runs = self.inline(cell);
                        self.generated(Element::parent(
                            Component::TableCell(Default::default()),
                            runs,
                        ))
                    })
                    .collect();
                Element::parent(Component::TableRow(Default::default()), cells)
            }
            ColumnList => {
                return Element::parent(Component::ColumnList(Default::default()), nested);
            }
            Column { column } => {
                return Element::parent(
                    Component::Column(elmethis::ColumnProps {
                        width_ratio: column.width_ratio.and_then(|ratio| ratio.try_into().ok()),
                        ..Default::default()
                    }),
                    nested,
                );
            }
            SyncedBlock { .. } => {
                return Element::parent(Component::Column(Default::default()), nested);
            }
            MeetingNotes { meeting_notes } => self.text_block(
                Component::Paragraph(Default::default()),
                &meeting_notes.title,
            ),
            Template { template } => self.text_block(
                Component::Paragraph(Default::default()),
                &template.rich_text,
            ),
            _ => Element::leaf(
                leaf(kind).unwrap_or_else(|| Component::Unsupported(Default::default())),
            ),
        };
        self.with_nested(body, nested)
    }

    fn with_nested(&mut self, body: Element, mut nested: Vec<String>) -> Element {
        if nested.is_empty() {
            return body;
        }
        // A paragraph, heading or leaf cannot contain block children in HTML.
        nested.insert(0, self.generated(body));
        Element::parent(Component::Column(Default::default()), nested)
    }

    fn heading(
        &mut self,
        level: HeadingLevel,
        heading: &nia::Heading,
        nested: Vec<String>,
    ) -> Element {
        let body = self.text_block(
            Component::Heading(elmethis::HeadingProps { level, text: None }),
            &heading.rich_text,
        );
        if heading.is_toggleable && !nested.is_empty() {
            return disclosure(vec![self.generated(body)], nested);
        }
        self.with_nested(body, nested)
    }

    fn with_text(
        &mut self,
        component: Component,
        runs: &[RichText],
        nested: Vec<String>,
    ) -> Element {
        let mut children = self.inline(runs);
        children.extend(nested);
        Element::parent(component, children)
    }
}

fn disclosure(summary: Vec<String>, nested: Vec<String>) -> Element {
    let mut element = Element::parent(Component::Toggle(Default::default()), nested);
    element.slots.insert("summary", summary);
    element
}

fn list_style(child: &ChildBlock) -> Option<ListStyle> {
    match kind(child) {
        BlockKind::BulletedListItem { .. } | BlockKind::ToDo { .. } => Some(ListStyle::Unordered),
        BlockKind::NumberedListItem { .. } => Some(ListStyle::Ordered),
        _ => None,
    }
}

fn plain(runs: &[RichText]) -> String {
    runs.iter().map(|run| run.plain_text.as_str()).collect()
}

fn caption(runs: &[RichText]) -> Option<String> {
    (!runs.is_empty()).then(|| plain(runs))
}

fn safe_url(value: &str) -> Option<NonEmptyString> {
    let url = Url::parse(value).ok()?;
    if !matches!(url.scheme(), "http" | "https")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return None;
    }
    NonEmptyString::try_from(String::from(url)).ok()
}

fn media_url(media: &Media) -> Option<NonEmptyString> {
    match &media.source {
        FileSource::External { external } => safe_url(&external.url),
        FileSource::File { file } => safe_url(&file.url),
        FileSource::FileUpload { .. } | FileSource::Unknown => None,
    }
}

// Nia maps inline annotations. Paragraphs and callouts instead have a
// block-level color, with the background choice encoded in the same token.
fn block_color(color: Color) -> Option<(&'static str, elmethis::NotionCalloutColor, bool)> {
    use Color::*;
    use elmethis::NotionCalloutColor as Palette;
    Some(match color {
        Gray | GrayBackground => ("gray", Palette::Gray, color == GrayBackground),
        Brown | BrownBackground => ("brown", Palette::Gray, color == BrownBackground),
        Orange | OrangeBackground => ("orange", Palette::Orange, color == OrangeBackground),
        Yellow | YellowBackground => ("yellow", Palette::Yellow, color == YellowBackground),
        Green | GreenBackground => ("green", Palette::Green, color == GreenBackground),
        Blue | BlueBackground => ("blue", Palette::Blue, color == BlueBackground),
        Purple | PurpleBackground => ("purple", Palette::Purple, color == PurpleBackground),
        Pink | PinkBackground => ("pink", Palette::Magenta, color == PinkBackground),
        Red | RedBackground => ("red", Palette::Red, color == RedBackground),
        Default | DefaultBackground | Unknown => return None,
    })
}

fn paragraph_props(color: Color) -> elmethis::ParagraphProps {
    let mut props = elmethis::ParagraphProps::default();
    if let Some((name, _, background)) = block_color(color) {
        if background {
            props.background_color = format!("var(--elmethis-color-notion-{name}-surface)")
                .try_into()
                .ok();
        } else {
            props.color = format!("var(--elmethis-color-notion-{name})")
                .try_into()
                .ok();
        }
    }
    props
}

fn callout_props(callout: &nia::TextWithIcon) -> elmethis::NotionCalloutProps {
    use elmethis::NotionCalloutVariant as Variant;
    let mut props = elmethis::NotionCalloutProps {
        icon: callout.icon.as_ref().and_then(callout_icon),
        ..Default::default()
    };
    if let Some((_, color, background)) = block_color(callout.color) {
        props.color = Some(color);
        props.variant = Some(if background {
            Variant::Filled
        } else {
            Variant::Outlined
        });
    } else if callout.color == Color::DefaultBackground {
        props.variant = Some(Variant::Filled);
    }
    props
}

fn callout_icon(icon: &Icon) -> Option<NotionCalloutIcon> {
    let (src, alt) = match icon {
        Icon::Emoji { emoji } => {
            return Some(NotionCalloutIcon::Emoji {
                emoji: emoji.clone(),
            });
        }
        Icon::CustomEmoji { custom_emoji } => (&custom_emoji.url, Some(custom_emoji.name.clone())),
        Icon::External { external } => (&external.url, None),
        Icon::File { file } => (&file.url, None),
        Icon::Icon { icon } => {
            let color = match icon.color.as_deref()? {
                "light_gray" => "lightgray",
                other => other,
            };
            let mut url = Url::parse("https://app.notion.com/icons").ok()?;
            url.path_segments_mut()
                .ok()?
                .push(&format!("{}_{color}.svg", icon.name));
            return Some(NotionCalloutIcon::Image {
                src: safe_url(url.as_str())?,
                alt: Some(icon.name.clone()),
            });
        }
        Icon::Unknown => return None,
    };
    Some(NotionCalloutIcon::Image {
        src: safe_url(src)?,
        alt,
    })
}

fn leaf(kind: &BlockKind) -> Option<Component> {
    use BlockKind::*;
    Some(match kind {
        Divider => Component::Divider(Default::default()),
        Equation { equation } => Component::Katex(elmethis::KatexProps {
            expression: equation.expression.clone(),
        }),
        Code { code } if code.language == "mermaid" => Component::Mermaid(elmethis::MermaidProps {
            code: plain(&code.rich_text),
        }),
        Code { code } => Component::CodeBlock(elmethis::CodeBlockProps {
            code: plain(&code.rich_text),
            language: Some(code.language.clone()),
            caption: caption(&code.caption),
        }),
        Image { image } => Component::BlockImage(elmethis::BlockImageProps {
            src: media_url(image)?,
            alt: image.name.clone(),
            caption: caption(&image.caption),
            width: None,
            height: None,
        }),
        Audio { audio } => Component::Audio(elmethis::AudioProps {
            src: media_url(audio)?,
            title: caption(&audio.caption).or_else(|| audio.name.clone()),
            artist: None,
            auto_play: None,
            r#loop: None,
            seek_step: None,
        }),
        Video { video } => Component::Video(elmethis::VideoProps {
            src: media_url(video)?,
            title: video.name.clone(),
            caption: caption(&video.caption),
            auto_play: None,
            r#loop: None,
            muted: None,
            poster: None,
            width: None,
            height: None,
        }),
        File { file } | Pdf { pdf: file } => Component::File(elmethis::FileProps {
            src: media_url(file)?,
            name: file.name.clone().or_else(|| caption(&file.caption)),
            filesize: None,
        }),
        Bookmark { bookmark } | Embed { embed: bookmark } => {
            bookmark_link(&bookmark.url, caption(&bookmark.caption))?
        }
        LinkPreview { link_preview } => bookmark_link(&link_preview.url, None)?,
        CustomPage {
            custom_page: custom,
        }
        | CustomBlock {
            custom_block: custom,
        } => title(&custom.title),
        _ => return None,
    })
}

fn title(text: &str) -> Component {
    Component::Paragraph(elmethis::ParagraphProps {
        text: Some(text.to_owned()),
        ..Default::default()
    })
}

fn bookmark_link(url: &str, title: Option<String>) -> Option<Component> {
    Some(Component::Bookmark(elmethis::BookmarkProps {
        url: safe_url(url)?,
        title,
        description: None,
        favicon: None,
        image: None,
    }))
}
