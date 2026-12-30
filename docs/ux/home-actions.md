# Flutter semantics tree excerpts

Captured using the widget tests with `--dart-define=DUMP_UX=true`. Each block is a node from the first rendered Home tree containing that label. These are Flutter nodes, not physical screen reader transcripts.

## Before

```text
       │       │ ├─SemanticsNode#15
       │       │ │   Rect.fromLTRB(0.0, 35.0, 93.5, 115.0)
       │       │ │   actions: focus, tap
       │       │ │   flags: isFocusable
       │       │ │   label: "Pickup info"
       │       │ │   textDirection: ltr
       │       │ ├─SemanticsNode#16
       │       │ │   Rect.fromLTRB(101.5, 35.0, 195.0, 115.0)
       │       │ │   actions: focus, tap
       │       │ │   flags: isFocusable
       │       │ │   label: "Call driver"
       │       │ │   textDirection: ltr
       │       │ ├─SemanticsNode#17
       │       │ │   Rect.fromLTRB(203.0, 35.0, 296.5, 115.0)
       │       │ │   actions: focus, tap
       │       │ │   flags: isFocusable
       │       │ │   label: "Share trip"
       │       │ │   textDirection: ltr
       │       │ └─SemanticsNode#18
       │       │     Rect.fromLTRB(304.5, 35.0, 398.0, 111.0)
       │       │     actions: focus, tap
       │       │     flags: isFocusable
       │       │     label: "Support"
       │       │     textDirection: ltr
       │       │ ├─SemanticsNode#34
       │       │ │   Rect.fromLTRB(20.0, 151.0, 193.0, 221.0)
       │       │ │   actions: focus, tap
       │       │ │   flags: isFocusable
       │       │ │   label: "Request seat"
       │       │ │   textDirection: ltr
       │       │ └─SemanticsNode#35
       │       │     Rect.fromLTRB(205.0, 151.0, 378.0, 221.0)
       │       │     actions: focus, tap
       │       │     flags: isFocusable
       │       │     label: "Not travelling"
       │       │     textDirection: ltr
```

## After

```text
       │       │ ├─SemanticsNode#27
       │       │ │   Rect.fromLTRB(0.0, 35.0, 93.5, 115.0)
       │       │ │   actions: focus, tap
       │       │ │   flags: isButton, hasEnabledState, isEnabled, isFocusable
       │       │ │   label: "Pickup info"
       │       │ │   textDirection: ltr
       │       │ ├─SemanticsNode#28
       │       │ │   Rect.fromLTRB(101.5, 35.0, 195.0, 115.0)
       │       │ │   actions: focus, tap
       │       │ │   flags: isButton, hasEnabledState, isEnabled, isFocusable
       │       │ │   label: "Call driver"
       │       │ │   textDirection: ltr
       │       │ ├─SemanticsNode#29
       │       │ │   Rect.fromLTRB(203.0, 35.0, 296.5, 115.0)
       │       │ │   actions: focus, tap
       │       │ │   flags: isButton, hasEnabledState, isEnabled, isFocusable
       │       │ │   label: "Share trip"
       │       │ │   textDirection: ltr
       │       │ └─SemanticsNode#30
       │       │     Rect.fromLTRB(304.5, 35.0, 398.0, 111.0)
       │       │     actions: focus, tap
       │       │     flags: isButton, hasEnabledState, isEnabled, isFocusable
       │       │     label: "Support"
       │       │     textDirection: ltr
       │       │   └─SemanticsNode#27
       │       │       Rect.fromLTRB(20.0, 217.7, 378.0, 269.7)
       │       │       actions: focus, tap
       │       │       flags: isButton, hasEnabledState, isEnabled, isFocusable
       │       │       label: "Find my commute"
       │       │       textDirection: ltr
       │       │ ├─SemanticsNode#26
       │       │ │   Rect.fromLTRB(20.0, 161.5, 173.0, 231.5)
       │       │ │   actions: focus, tap
       │       │ │   flags: isButton, hasEnabledState, isEnabled, isFocusable
       │       │ │   label: "Request seat"
       │       │ │   textDirection: ltr
       │       │ └─SemanticsNode#27
       │       │     Rect.fromLTRB(185.0, 151.0, 338.0, 242.0)
       │       │     actions: focus, tap
       │       │     flags: isButton, hasEnabledState, isEnabled, isFocusable
       │       │     label: "Not travelling"
       │       │     textDirection: ltr
```
