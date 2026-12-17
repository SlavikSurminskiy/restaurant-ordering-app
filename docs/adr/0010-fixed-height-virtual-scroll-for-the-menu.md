# Fixed-height virtual scroll for the menu

The large menu is rendered with `cdk-virtual-scroll-viewport` and one fixed row height for both category headers and dishes. Every row has the same height, so long descriptions are cut to one line.

## Considered options

- **A custom `VirtualScrollStrategy`** with a height per row kind: too much code of our own to maintain.
- **`autosize` from `@angular/cdk-experimental`**: no `scrollToIndex`, which breaks the category navigation.
- **A plain `@for` list** with `scrollIntoView` and `IntersectionObserver`: gives up virtualization, which the large menu needs.
