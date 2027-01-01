//! Turns a OneNote section or package into JSON plus a list of files.
//!
//! The page layout stays in OneNote's own units (half inches for positions,
//! 0.01 mm for ink). Everything about notebooks, sheets and limits is decided in
//! web/src/notes-import-blocks.js, so this part only reads.

mod json;
mod wasm;

use json::Json;
use onenote_parser::Parser;
use onenote_parser::contents::{
    Content, EmbeddedFile, EmbeddedObject, Image, Ink, NoteTag, OutlineElement, OutlineItem,
    ParagraphStyling, RichText, Table,
};
use onenote_parser::page::{Page, PageContent};
use onenote_parser::property::common::ColorRef;
use onenote_parser::section::Section;
use std::io::{Cursor, Read};
use typed_path::TypedPath;

/// A damaged file can nest without end; no real outline comes near this.
const DEEPEST: usize = 64;

pub enum Blob {
    Image(Image),
    File(EmbeddedFile),
}

impl Blob {
    pub fn read(&self) -> Option<Vec<u8>> {
        let mut bytes = Vec::new();
        match self {
            Blob::Image(image) => image.read()?.read_to_end(&mut bytes).ok()?,
            Blob::File(file) => file.read().read_to_end(&mut bytes).ok()?,
        };
        Some(bytes)
    }
}

/// No file is ever opened from disk: the app hands over the bytes.
#[derive(Clone, Copy)]
struct NoFiles;

impl onenote_parser::FileSystem for NoFiles {
    fn exists(&self, _: TypedPath) -> std::io::Result<bool> {
        Ok(false)
    }
    fn canonicalize(&self, path: TypedPath) -> std::io::Result<typed_path::TypedPathBuf> {
        Ok(path.to_path_buf())
    }
    fn is_directory(&self, _: TypedPath) -> std::io::Result<bool> {
        Ok(false)
    }
    fn read_dir(&self, _: TypedPath) -> std::io::Result<Vec<typed_path::TypedPathBuf>> {
        Ok(Vec::new())
    }
    fn read_file(&self, _: TypedPath) -> std::io::Result<Vec<u8>> {
        Err(std::io::ErrorKind::Unsupported.into())
    }
    fn write_file(&self, _: TypedPath, _: &[u8]) -> std::io::Result<()> {
        Err(std::io::ErrorKind::Unsupported.into())
    }
    fn stream_to_file(&self, _: TypedPath, _: &mut dyn Read) -> std::io::Result<()> {
        Err(std::io::ErrorKind::Unsupported.into())
    }
    fn make_dir(&self, _: TypedPath) -> std::io::Result<()> {
        Err(std::io::ErrorKind::Unsupported.into())
    }
}

pub fn read_section(data: &[u8], name: &str) -> Result<(String, Vec<Blob>), String> {
    let section = Parser::new_with_fs(NoFiles)
        .parse_section_buffer(data, TypedPath::derive(name))
        .map_err(|error| error.to_string())?;
    let mut writer = Writer { json: Json(String::new()), blobs: Vec::new() };
    writer.section(&section);
    Ok((writer.json.0, writer.blobs))
}

/// The names and sizes in a .onepkg, which is a Windows cabinet.
pub fn list_package(data: &[u8]) -> Result<String, String> {
    let cabinet = cab::Cabinet::new(Cursor::new(data)).map_err(|error| error.to_string())?;
    let mut json = Json(String::new());
    let entries = cabinet.folder_entries().flat_map(|folder| folder.file_entries());
    json.list(entries, |json, entry| {
        json.open("entry");
        json.key("name");
        json.text(&entry_name(entry.name()));
        json.key("size");
        json.number(entry.uncompressed_size() as f64);
        json.close();
    });
    Ok(json.0)
}

pub fn read_entry(data: &[u8], index: usize) -> Result<Vec<u8>, String> {
    let mut cabinet = cab::Cabinet::new(Cursor::new(data)).map_err(|error| error.to_string())?;
    let name = cabinet
        .folder_entries()
        .flat_map(|folder| folder.file_entries())
        .nth(index)
        .map(|entry| entry.name().to_string())
        .ok_or("no such entry")?;
    let mut bytes = Vec::new();
    cabinet
        .read_file(&name)
        .and_then(|mut file| file.read_to_end(&mut bytes))
        .map_err(|error| error.to_string())?;
    Ok(bytes)
}

/// OneNote writes UTF-8 names without saying so, and they then arrive one
/// character per byte.
fn entry_name(name: &str) -> String {
    let bytes: Option<Vec<u8>> = name.chars().map(|c| u8::try_from(c as u32).ok()).collect();
    bytes
        .filter(|bytes| !bytes.is_ascii())
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .unwrap_or_else(|| name.to_string())
}

struct Writer {
    json: Json,
    blobs: Vec<Blob>,
}

impl Writer {
    fn section(&mut self, section: &Section) {
        self.json.open("section");
        self.json.key("name");
        self.json.text(section.display_name());
        self.json.key("warnings");
        self.json.number(section.report().warnings().len() as f64);
        self.json.key("pages");
        self.json.0.push('[');
        let pages = section.page_series().iter().flat_map(|series| series.pages());
        for (index, page) in pages.enumerate() {
            if index > 0 {
                self.json.0.push(',');
            }
            self.page(page);
        }
        self.json.0.push(']');
        self.json.close();
    }

    fn page(&mut self, page: &Page) {
        self.json.open("page");
        self.json.key("id");
        self.json.text(page.link_target_id());
        self.json.key("title");
        self.json.text(page.title_text().unwrap_or(""));
        // Only what was written in the title box. "title" falls back to the first words.
        self.json.key("head");
        self.json.0.push('[');
        let mut first = true;
        for outline in page.title().iter().flat_map(|title| title.contents()) {
            self.elements(outline.items(), 0, &mut first);
        }
        self.json.0.push(']');
        self.json.key("level");
        self.json.number(page.level() as f64);
        self.json.key("created");
        self.json.number(page.created_time().unix_timestamp() as f64);
        self.json.key("updated");
        self.json.number(page.updated_time().unix_timestamp() as f64);
        self.json.key("items");
        self.json.0.push('[');
        for (index, content) in page.contents().iter().enumerate() {
            if index > 0 {
                self.json.0.push(',');
            }
            match content {
                PageContent::Outline(outline) => {
                    self.json.open("outline");
                    self.json.maybe_number("x", outline.offset_horizontal());
                    self.json.maybe_number("y", outline.offset_vertical());
                    self.json.maybe_number("w", outline.layout_max_width());
                    self.json.key("c");
                    self.outline_items(outline.items());
                    self.json.close();
                }
                PageContent::Image(image) => self.image(image),
                PageContent::EmbeddedFile(file) => self.file(file),
                PageContent::Ink(ink) => self.ink(ink),
                PageContent::Unknown => self.unknown(),
            }
        }
        self.json.0.push(']');
        self.json.close();
    }

    /// Writes the elements one after another, each with its depth.
    fn outline_items(&mut self, items: &[OutlineItem]) {
        self.json.0.push('[');
        let mut first = true;
        self.elements(items, 0, &mut first);
        self.json.0.push(']');
    }

    fn elements(&mut self, items: &[OutlineItem], depth: usize, first: &mut bool) {
        if depth > DEEPEST {
            return;
        }
        for item in items {
            match item {
                // A group only says "one step further in".
                OutlineItem::Group(group) => self.elements(group.outlines(), depth + 1, first),
                OutlineItem::Element(element) => self.element(element, depth, first),
            }
        }
    }

    fn element(&mut self, element: &OutlineElement, depth: usize, first: &mut bool) {
        if !*first {
            self.json.0.push(',');
        }
        *first = false;
        self.json.open("element");
        self.json.key("d");
        self.json.number(depth as f64);
        if let Some(list) = element.list_contents().first() {
            // A number format holds the placeholder U+FFFD for the counter.
            let format: String = list.list_format().iter().collect();
            self.json.key("list");
            self.json.text(if format.contains('\u{fffd}') { "number" } else { "bullet" });
            if let Some(restart) = list.list_restart() {
                self.json.key("start");
                self.json.number(restart as f64);
            }
        }
        self.json.key("c");
        self.json.0.push('[');
        for (index, content) in element.contents().iter().enumerate() {
            if index > 0 {
                self.json.0.push(',');
            }
            match content {
                Content::RichText(text) => self.rich_text(text),
                Content::Table(table) => self.table(table, depth),
                Content::Image(image) => self.image(image),
                Content::EmbeddedFile(file) => self.file(file),
                Content::Ink(ink) => self.ink(ink),
                _ => self.unknown(),
            }
        }
        self.json.0.push(']');
        self.json.close();
        self.elements(element.children(), depth + 1, first);
    }

    fn rich_text(&mut self, text: &RichText) {
        self.json.open("text");
        self.json.key("s");
        self.json.text(text.text());
        let base = text.paragraph_style();
        if let Some(style) = base.style_id() {
            self.json.key("style");
            self.json.text(style);
        }
        // Ends are UTF-16 positions, which is what JavaScript strings count in.
        let ends = text.text_run_indices();
        self.json.key("runs");
        self.json.list(text.text_run_formatting().iter().enumerate(), |json, (index, run)| {
            json.0.push('[');
            json.number(ends.get(index).map_or(-1.0, |end| *end as f64));
            json.0.push(',');
            json.number(flags(run) as f64);
            json.0.push(',');
            json.number(run.font_size().or(base.font_size()).unwrap_or(0) as f64);
            json.0.push(',');
            json.text(&color(run.font_color()));
            json.0.push(']');
        });
        let links = text.hyperlinks();
        if !links.is_empty() {
            self.json.key("links");
            self.json.list(links.iter(), |json, link| {
                json.0.push('[');
                json.number(link.start() as f64);
                json.0.push(',');
                json.number(link.end() as f64);
                json.0.push(',');
                json.text(link.target());
                json.0.push(']');
            });
        }
        self.tags(text.note_tags());
        let math = text.math_inline_objects();
        if text.text_run_formatting().iter().any(|run| run.math_formatting()) {
            // One for each run: what the equation part that starts there is, its columns and its signs.
            self.json.key("math");
            self.json.list(math, |json, part| {
                json.0.push('[');
                json.number(part.object_type() as u32 as f64);
                json.0.push(',');
                json.number(part.column().unwrap_or(0) as f64);
                for sign in [part.char(), part.char1(), part.char2()] {
                    json.0.push(',');
                    json.text(&sign.map(String::from).unwrap_or_default());
                }
                json.0.push(']');
            });
        }
        if !text.embedded_objects().is_empty() {
            self.json.key("ink");
            self.json.list(text.embedded_objects(), |json, object| match object {
                EmbeddedObject::Ink(container) => {
                    json.open("word");
                    if let Some(bounds) = container.bounding_box() {
                        json.maybe_number("x", Some(bounds.x()));
                        json.maybe_number("y", Some(bounds.y()));
                        json.maybe_number("w", Some(bounds.width()));
                        json.maybe_number("h", Some(bounds.height()));
                    }
                    json.key("strokes");
                    strokes(json, container.ink());
                    json.close();
                }
                EmbeddedObject::InkSpace(space) => {
                    json.open("space");
                    json.maybe_number("w", Some(space.width()));
                    json.maybe_number("h", Some(space.height()));
                    json.close();
                }
                EmbeddedObject::InkLineBreak => {
                    json.open("break");
                    json.close();
                }
            });
        }
        self.json.close();
    }

    fn tags(&mut self, tags: &[NoteTag]) {
        let known: Vec<_> = tags.iter().filter_map(|tag| tag.definition().map(|d| (tag, d))).collect();
        if known.is_empty() {
            return;
        }
        self.json.key("tags");
        self.json.list(known, |json, (tag, definition)| {
            json.open("tag");
            json.key("label");
            json.text(definition.label());
            json.flag("box", definition.shape().is_checkable());
            json.flag("done", tag.item_status().completed());
            json.close();
        });
    }

    fn table(&mut self, table: &Table, depth: usize) {
        self.json.open("table");
        self.json.key("w");
        self.json.list(table.col_widths(), |json, width| json.number(*width as f64));
        self.json.key("rows");
        self.json.0.push('[');
        for (row_index, row) in table.contents().iter().enumerate() {
            if row_index > 0 {
                self.json.0.push(',');
            }
            self.json.0.push('[');
            for (cell_index, cell) in row.contents().iter().enumerate() {
                if cell_index > 0 {
                    self.json.0.push(',');
                }
                self.json.0.push('[');
                let mut first = true;
                // Tables can hold tables; the shared depth stops an endless one.
                if depth < DEEPEST {
                    for element in cell.contents() {
                        self.element(element, depth + 1, &mut first);
                    }
                }
                self.json.0.push(']');
            }
            self.json.0.push(']');
        }
        self.json.0.push(']');
        self.json.close();
    }

    fn image(&mut self, image: &Image) {
        self.json.open("image");
        if image.size().is_some_and(|size| size > 0) {
            self.json.key("blob");
            self.json.number(self.blobs.len() as f64);
            self.blobs.push(Blob::Image(image.clone()));
        }
        if let Some(extension) = image.extension() {
            self.json.key("ext");
            self.json.text(extension);
        }
        if let Some(alt) = image.alt_text() {
            self.json.key("alt");
            self.json.text(alt);
        }
        self.json.maybe_number("x", image.offset_horizontal());
        self.json.maybe_number("y", image.offset_vertical());
        self.json.maybe_number("w", image.layout_max_width().or(image.picture_width()));
        self.json.maybe_number("h", image.layout_max_height().or(image.picture_height()));
        self.json.maybe_number("pw", image.picture_width());
        self.json.maybe_number("ph", image.picture_height());
        self.json.flag("back", image.is_background());
        self.tags(image.note_tags());
        self.json.close();
    }

    fn file(&mut self, file: &EmbeddedFile) {
        self.json.open("file");
        self.json.key("name");
        self.json.text(file.filename());
        self.json.key("size");
        self.json.number(file.size() as f64);
        if file.size() > 0 {
            self.json.key("blob");
            self.json.number(self.blobs.len() as f64);
            self.blobs.push(Blob::File(file.clone()));
        }
        self.json.maybe_number("x", file.offset_horizontal());
        self.json.maybe_number("y", file.offset_vertical());
        self.json.close();
    }

    fn ink(&mut self, ink: &Ink) {
        self.json.open("ink");
        self.json.maybe_number("x", ink.offset_horizontal());
        self.json.maybe_number("y", ink.offset_vertical());
        self.json.key("strokes");
        strokes(&mut self.json, ink);
        self.json.close();
    }

    fn unknown(&mut self) {
        self.json.open("unknown");
        self.json.close();
    }
}

fn strokes(json: &mut Json, ink: &Ink) {
    json.0.push('[');
    let mut first = true;
    add_strokes(json, ink, 0.0, 0.0, 0, &mut first);
    json.0.push(']');
}

fn add_strokes(json: &mut Json, ink: &Ink, x: f32, y: f32, depth: usize, first: &mut bool) {
    if depth > DEEPEST {
        return;
    }
    for stroke in ink.ink_strokes() {
        if !*first {
            json.0.push(',');
        }
        *first = false;
        json.open("stroke");
        json.key("w");
        json.number(stroke.width() as f64);
        json.maybe_number("h", Some(stroke.height()));
        if let Some(tip) = stroke.pen_tip() {
            json.key("tip");
            json.number(tip as f64);
        }
        if let Some(alpha) = stroke.transparency() {
            json.key("alpha");
            json.number(alpha as f64);
        }
        if let Some(color) = stroke.color() {
            json.key("color");
            // COLORREF is stored blue first.
            json.text(&format!("#{:02x}{:02x}{:02x}", color & 255, (color >> 8) & 255, (color >> 16) & 255));
        }
        json.key("p");
        json.0.push('[');
        for (index, point) in stroke.absolute_path().iter().enumerate() {
            if index > 0 {
                json.0.push(',');
            }
            json.number((point.x() + x).round() as f64);
            json.0.push(',');
            json.number((point.y() + y).round() as f64);
        }
        json.0.push(']');
        json.close();
    }
    for child in ink.child_groups() {
        // A group's own position is in half inches, 1270 ink units each.
        let dx = x + child.offset_horizontal().unwrap_or(0.0) * 1270.0;
        let dy = y + child.offset_vertical().unwrap_or(0.0) * 1270.0;
        add_strokes(json, child, dx, dy, depth + 1, first);
    }
}

/// bold 1, italic 2, underline 4, strikethrough 8, hidden 16, highlight 32,
/// superscript 64, subscript 128, maths 256
fn flags(run: &ParagraphStyling) -> u32 {
    [
        run.bold(),
        run.italic(),
        run.underline(),
        run.strikethrough(),
        run.hidden(),
        run.highlight().is_some_and(|c| matches!(c, ColorRef::Manual { .. })),
        run.superscript(),
        run.subscript(),
        run.math_formatting(),
    ]
    .iter()
    .enumerate()
    .map(|(bit, on)| (*on as u32) << bit)
    .sum()
}

fn color(color: Option<ColorRef>) -> String {
    match color {
        Some(ColorRef::Manual { r, g, b }) => format!("#{r:02x}{g:02x}{b:02x}"),
        _ => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_without_the_utf8_mark_are_repaired() {
        assert_eq!(entry_name("T\u{c3}\u{a9}st!.one"), "Tést!.one");
        assert_eq!(entry_name("Plain.one"), "Plain.one");
        assert_eq!(entry_name("Tést.one"), "Tést.one");
        assert_eq!(entry_name("物理.one"), "物理.one");
    }

    #[test]
    fn broken_numbers_and_controls_stay_valid_json() {
        let mut json = Json(String::new());
        json.number(f64::NAN);
        json.text("a\"b\u{1}\n");
        assert_eq!(json.0, "0\"a\\\"b\\u0001\\n\"");
    }

    #[test]
    fn rubbish_is_refused_without_a_panic() {
        assert!(read_section(b"not a notebook", "x.one").is_err());
        assert!(read_section(&[], "x.one").is_err());
        assert!(list_package(b"MSCF").is_err());
    }
}
