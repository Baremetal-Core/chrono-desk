Please add a simple display option to Chrono Desk for my Samsung DeX setup.

## Problem

Samsung DeX outputs:

```text
1920×1080 (16:9)
```

but my physical touchscreen is:

```text
1920×1280 (3:2)
```

The monitor stretches the DeX image vertically, so the UI looks too tall.

The correction factor is:

```text
1080 / 1280 = 0.84375
```

and the inverse layout factor is:

```text
1280 / 1080 = 1.185185
```

## What I want

Add a simple display setting:

```text
Display correction

- Default
- DeX 16:9 → 3:2 panel
```

Store the selected option in `localStorage` so it only affects this browser/device.

Do NOT auto-detect the device. Manual selection is enough.

## Behavior

When `Default` is selected:

- render exactly as before

When `DeX 16:9 → 3:2 panel` is selected:

- compensate for the vertical stretching
- circles should look circular
- squares should look square
- text and clock cards should not look vertically stretched
- the UI should still fill the entire physical screen
- touch/click targets must remain aligned with what the user sees

A possible approach is:

```css
height: 118.5185vh;
transform: scaleY(0.84375);
transform-origin: top center;
```

but inspect the current layout first and use a cleaner implementation if appropriate.

Please avoid applying the transform directly to `html` or `body` if that causes issues with:

- fixed elements
- dialogs
- touch coordinates
- overlays
- clipping

Prefer applying the correction to the main app/root layout container.

Use a localStorage key such as:

```text
chrono-desk-display-profile
```

with values:

```text
default
dex-3x2
```

After implementing, briefly explain:

- which files were changed
- where the setting was added
- how the correction works
- how the value is stored