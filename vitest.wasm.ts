// For the projects whose tests run MicroPython (WebAssembly) in several threads. V8 sometimes crashes the
// whole test process while it frees that code (Windows CI: "Check failed: jit_page_->allocations_.erase(addr)
// == 1"). Test processes are short, so they keep it instead. A project doesn't get the root config's
// execArgv, so each one names it.
export const WASM_ARGV = ["--no-wasm-code-gc"];
