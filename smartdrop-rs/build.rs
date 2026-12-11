fn main() {
    println!("cargo:rerun-if-env-changed=TARGET");

    // ESP linker scripts and embedded-test support are only valid for the
    // embedded RISC-V target. Keep host-side protocol unit tests linkable.
    let target = std::env::var("TARGET").unwrap_or_default();
    if target.starts_with("riscv32") {
        linker_be_nice();
        println!("cargo:rustc-link-arg-tests=-Tembedded-test.x");
        println!("cargo:rustc-link-arg=-Tdefmt.x");
        // Keep linkall.x last: it may otherwise conflict with flip-link.
        println!("cargo:rustc-link-arg=-Tlinkall.x");
    }
}

fn linker_be_nice() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() > 2 {
        let kind = &args[1];
        let what = &args[2];

        match kind.as_str() {
            "undefined-symbol" => match what.as_str() {
                what if what.starts_with("_defmt_") => {
                    eprintln!();
                    eprintln!(
                        "💡 `defmt` not found - make sure `defmt` is added as a dependency and the `defmt.x` linker script is linked."
                    );
                    eprintln!();
                }
                "_stack_start" => {
                    eprintln!();
                    eprintln!("💡 Is the `linkall.x` linker script missing?");
                    eprintln!();
                }
                what if what.starts_with("esp_rtos_") => {
                    eprintln!();
                    eprintln!(
                        "💡 `esp-radio` has no scheduler enabled. Make sure `esp-rtos` has been initialized."
                    );
                    eprintln!();
                }
                "embedded_test_linker_file_not_added_to_rustflags" => {
                    eprintln!();
                    eprintln!(
                        "💡 `embedded-test` not found - make sure `embedded-test.x` is added to the test link arguments."
                    );
                    eprintln!();
                }
                "free"
                | "malloc"
                | "calloc"
                | "get_free_internal_heap_size"
                | "malloc_internal"
                | "realloc_internal"
                | "calloc_internal"
                | "free_internal" => {
                    eprintln!();
                    eprintln!(
                        "💡 Did you forget the `esp-alloc` dependency or fail to enable its compatibility support?"
                    );
                    eprintln!();
                }
                _ => (),
            },
            _ => std::process::exit(1),
        }

        std::process::exit(0);
    }

    println!(
        "cargo:rustc-link-arg=--error-handling-script={}",
        std::env::current_exe().unwrap().display()
    );
}
