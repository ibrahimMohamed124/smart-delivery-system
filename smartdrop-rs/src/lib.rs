#![no_std]

#[cfg(test)]
extern crate std;

pub mod protocol;

/// Shared locker state rules used by the embedded target and browser WASM build.
pub use locker_core;
