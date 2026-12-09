# lmnop

Zero-VDOM element/template engine (`lmn`) and reactive/async/abort operation layer (`op`).

- **Elements & slots (`lmn`)**: builds from markup strings, tag names, existing elements/`<template>`/`<symbol>`, or `#id`; maps plain attributes, `data`, and `on` listeners; replaces `[data-lmn="..."]` slots (including text nodes and shared signals); mounts via `lmn.mount`; generates collision-safe IDs via `lmn.id`.
- **Operations (`op`)**: reactive `op.signal(...)`, `op.abort(...)` teardown, and `await op(...[fn1(), fn2()])` async execution with automatic teardown/abort by default and explicit opt-out.
