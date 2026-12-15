---
name: Wouter route JSX children prevent page remounts
description: Always pass JSX children to wouter Route instead of inline component={() => ...} arrow functions so parent re-renders never wipe page state.
---

Never pass inline arrow functions to wouter's `component` prop (`<Route path="..." component={() => <Page />} />`). Use JSX children (`<Route path="..."><Page /></Route>`) or a module-level component reference instead.

**Why:** Wouter passes the `component` prop to `React.createElement`. An inline arrow function creates a new component type on every parent re-render — triggered whenever background polling (such as payment alerts or unread messages) or a post-save query invalidation updates the app shell — causing React to unmount and remount the active page and reset its selected project back to the default project.

**How to apply:** When adding or editing routes in the main app router, always wrap gated pages as JSX children inside `<Route path="...">...</Route>` rather than passing an inline callback to `component`.
