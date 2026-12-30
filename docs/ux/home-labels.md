# Flutter semantics tree excerpts

Captured using the widget tests with `--dart-define=DUMP_UX=true`. Each block is a node from the first rendered Home tree containing that label. These are Flutter nodes, not physical screen reader transcripts.

## Before

```text
       │       ├─SemanticsNode#8
       │       │ │ Rect.fromLTRB(16.0, 12.0, 414.0, 112.0)
       │       │ │ tags: RenderViewport.twoPane
       │       │ │ label:
       │       │ │   "Good afternoon, Kofi
       │       │ │   Your journey is confirmed for this departure."
       │       │ │ textDirection: ltr
       │       ├─SemanticsNode#22
       │       │   Rect.fromLTRB(16.0, 821.0, 414.0, 878.0)
       │       │   tags: RenderViewport.twoPane
       │       │   actions: focus, tap
       │       │   flags: isFocusable
       │       │   label:
       │       │     "Commute plan active
       │       │     12 rides remaining
       │       │     View plan"
       │       │   textDirection: ltr
       ├─SemanticsNode#29
       │   Rect.fromLTRB(16.0, 1382.0, 99.0, 1438.0)
       │   actions: focus, tap
       │   flags: isSelected, isButton, isFocusable, hasSelectedState
       │   traversalParentIdentifier: _OverlayPortalState#83c64
       │   label: "Home"
       │   tooltip: "Home"
       │   textDirection: ltr
       ├─SemanticsNode#30
       │   Rect.fromLTRB(99.0, 1382.0, 182.0, 1438.0)
       │   actions: focus, tap
       │   flags: isButton, isFocusable, hasSelectedState
       │   traversalParentIdentifier: _OverlayPortalState#68971
       │   label: "Trips"
       │   tooltip: "Trips"
       │   textDirection: ltr
       ├─SemanticsNode#31
       │   Rect.fromLTRB(182.0, 1382.0, 265.0, 1438.0)
       │   actions: focus, tap
       │   flags: isButton, isFocusable, hasSelectedState
       │   traversalParentIdentifier: _OverlayPortalState#b7b39
       │   label: "Wallet"
       │   tooltip: "Wallet"
       │   textDirection: ltr
       ├─SemanticsNode#32
       │   Rect.fromLTRB(265.0, 1382.0, 348.0, 1438.0)
       │   actions: focus, tap
       │   flags: isButton, isFocusable, hasSelectedState
       │   traversalParentIdentifier: _OverlayPortalState#5ad57
       │   label: "Profile"
       │   tooltip: "Profile"
       │   textDirection: ltr
```

## After

```text
       │       ├─SemanticsNode#8
       │       │ │ Rect.fromLTRB(16.0, 12.0, 414.0, 112.0)
       │       │ │ tags: RenderViewport.twoPane
       │       │ │ label: "Good afternoon, Kofi. Your journey is confirmed for this
       │       │ │   departure."
       │       │ │ textDirection: ltr
       │       ├─SemanticsNode#22
       │       │   Rect.fromLTRB(16.0, 821.0, 414.0, 878.0)
       │       │   tags: RenderViewport.twoPane
       │       │   actions: focus, tap
       │       │   flags: isButton, isFocusable
       │       │   label: "Commute plan active. 12 rides remaining. View plan"
       │       │   textDirection: ltr
       ├─SemanticsNode#29
       │   Rect.fromLTRB(16.0, 1382.0, 99.0, 1438.0)
       │   actions: focus, tap
       │   flags: isSelected, isButton, isFocusable, hasSelectedState
       │   traversalParentIdentifier: _OverlayPortalState#2eb08
       │   label: "Home"
       │   textDirection: ltr
       ├─SemanticsNode#30
       │   Rect.fromLTRB(99.0, 1382.0, 182.0, 1438.0)
       │   actions: focus, tap
       │   flags: isButton, isFocusable, hasSelectedState
       │   traversalParentIdentifier: _OverlayPortalState#ed3a1
       │   label: "Trips"
       │   textDirection: ltr
       ├─SemanticsNode#31
       │   Rect.fromLTRB(182.0, 1382.0, 265.0, 1438.0)
       │   actions: focus, tap
       │   flags: isButton, isFocusable, hasSelectedState
       │   traversalParentIdentifier: _OverlayPortalState#717ed
       │   label: "Wallet"
       │   textDirection: ltr
       ├─SemanticsNode#32
       │   Rect.fromLTRB(265.0, 1382.0, 348.0, 1438.0)
       │   actions: focus, tap
       │   flags: isButton, isFocusable, hasSelectedState
       │   traversalParentIdentifier: _OverlayPortalState#19212
       │   label: "Profile"
       │   textDirection: ltr
```
