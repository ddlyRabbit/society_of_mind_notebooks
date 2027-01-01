//! Just enough JSON writing for the reader's output.

pub struct Json(pub String);

impl Json {
    pub fn text(&mut self, value: &str) {
        self.0.push('"');
        for c in value.chars() {
            match c {
                '"' => self.0.push_str("\\\""),
                '\\' => self.0.push_str("\\\\"),
                '\n' => self.0.push_str("\\n"),
                c if (c as u32) < 0x20 || c == '\u{2028}' || c == '\u{2029}' => {
                    self.0.push_str(&format!("\\u{:04x}", c as u32))
                }
                c => self.0.push(c),
            }
        }
        self.0.push('"');
    }

    pub fn number(&mut self, value: f64) {
        let rounded = (value * 1000.0).round() / 1000.0;
        // JSON has no NaN or infinity, and a damaged file can hold both.
        let safe = if rounded.is_finite() { rounded } else { 0.0 };
        self.0.push_str(&safe.to_string());
    }

    pub fn list<T>(&mut self, items: impl IntoIterator<Item = T>, mut write: impl FnMut(&mut Self, T)) {
        self.0.push('[');
        for (index, item) in items.into_iter().enumerate() {
            if index > 0 {
                self.0.push(',');
            }
            write(self, item);
        }
        self.0.push(']');
    }

    /// Starts an object with its kind, so every later key can begin with a comma.
    pub fn open(&mut self, kind: &str) {
        self.0.push_str("{\"t\":");
        self.text(kind);
    }

    pub fn key(&mut self, name: &str) {
        self.0.push(',');
        self.text(name);
        self.0.push(':');
    }

    pub fn close(&mut self) {
        self.0.push('}');
    }

    pub fn maybe_number(&mut self, name: &str, value: Option<f32>) {
        if let Some(value) = value.filter(|v| v.is_finite()) {
            self.key(name);
            self.number(value as f64);
        }
    }

    pub fn flag(&mut self, name: &str, value: bool) {
        if value {
            self.key(name);
            self.0.push('1');
        }
    }
}
