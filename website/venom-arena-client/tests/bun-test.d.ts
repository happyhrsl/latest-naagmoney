// Type support for `bun test` files.
//
// `bunx tsc --noEmit` typechecks tests/ too (tsconfig include is repo-wide),
// and the test files import from 'bun:test'. Referencing bun-types here —
// instead of a global tsconfig "types" entry — scopes the Bun globals and the
// 'bun:test' module declaration to this directory without restricting the
// auto-inclusion of @types/* packages elsewhere in the app.
/// <reference types="bun-types" />
