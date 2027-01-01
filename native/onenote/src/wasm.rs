//! The calls JavaScript makes. Plain numbers in and out, so no generated glue is
//! needed: see web/src/notes-import-worker.js for the other side.
//!
//! An answer stays in place until the next call that returns one.

use crate::{Blob, list_package, read_entry, read_section};
use std::cell::RefCell;

#[derive(Default)]
struct State {
    input: Vec<u8>,
    package: Vec<u8>,
    answer: Vec<u8>,
    blobs: Vec<Blob>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::default();
}

fn finish(state: &mut State, result: Result<Vec<u8>, String>) -> i32 {
    let (bytes, code) = match result {
        Ok(bytes) => (bytes, 0),
        Err(message) => (message.into_bytes(), 1),
    };
    state.answer = bytes;
    code
}

/// Makes room for the next file and returns where to copy it.
#[unsafe(no_mangle)]
pub extern "C" fn input(size: usize) -> *mut u8 {
    STATE.with_borrow_mut(|state| {
        state.input = vec![0; size];
        state.input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn answer() -> *const u8 {
    STATE.with_borrow(|state| state.answer.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn answer_size() -> usize {
    STATE.with_borrow(|state| state.answer.len())
}

/// Keeps the input as the open package and answers with its list of files.
#[unsafe(no_mangle)]
pub extern "C" fn open_package() -> i32 {
    STATE.with_borrow_mut(|state| {
        state.package = std::mem::take(&mut state.input);
        let result = list_package(&state.package).map(String::into_bytes);
        finish(state, result)
    })
}

/// Reads one section of the open package.
#[unsafe(no_mangle)]
pub extern "C" fn open_entry(index: usize) -> i32 {
    STATE.with_borrow_mut(|state| {
        state.blobs.clear();
        let result = read_entry(&state.package, index).and_then(|data| read_section(&data, "Section.one"));
        section(state, result)
    })
}

/// Reads the input as one section.
#[unsafe(no_mangle)]
pub extern "C" fn open_section() -> i32 {
    STATE.with_borrow_mut(|state| {
        state.blobs.clear();
        let data = std::mem::take(&mut state.input);
        let result = read_section(&data, "Section.one");
        section(state, result)
    })
}

/// Answers with the bytes of a picture or file of the open section.
#[unsafe(no_mangle)]
pub extern "C" fn open_blob(index: usize) -> i32 {
    STATE.with_borrow_mut(|state| {
        let result = state
            .blobs
            .get(index)
            .and_then(Blob::read)
            .ok_or_else(|| "no such file".to_string());
        finish(state, result)
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn finish_file() {
    STATE.with_borrow_mut(|state| *state = State::default());
}

fn section(state: &mut State, result: Result<(String, Vec<Blob>), String>) -> i32 {
    let result = result.map(|(json, blobs)| {
        state.blobs = blobs;
        json.into_bytes()
    });
    finish(state, result)
}
