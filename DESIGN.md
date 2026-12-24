---
name: Banana One
description: Minimalist, premium, Apple-inspired toolkit with a banana-yellow accent.
colors:
  ink: "#18181B"
  muted-ink: "#71717A"
  paper: "#FAFAFA"
  panel: "#FFFFFF"
  line: "#E4E4E7"
  control-line: "#71717A"
  banana: "#FACC15"
  banana-hover: "#EAB308"
  banana-wash: "#FEF9C3"
  banana-border: "#CA8A04"
  banana-border-hover: "#A16207"
  panel-hover: "#F4F4F5"
  scroll-thumb: "#CA8A04"
  scroll-thumb-hover: "#A16207"
  leaf: "#3E6B52"
  error: "#A34439"
  focus: "#245B88"
typography:
  title:
    fontFamily: "Inter, Geist, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "15px"
    fontWeight: 720
    lineHeight: 1.15
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Inter, Geist, -apple-system, BlinkMacSystemFont, Segoe UI, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
  label:
    fontSize: "11px"
  support:
    fontSize: "12px"
rounded:
  button: "0"
  input: "4px"
  surface: "8px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "18px"
components:
  button-primary:
    backgroundColor: "{colors.banana}"
    textColor: "{colors.ink}"
    rounded: "{rounded.button}"
    padding: "0 13px"
    height: "44px"
---

# Design System: Banana One

## Overview

**Creative North Star: “One extension. Endless possibilities.”** Minimalist, premium, Apple-inspired. Logo: a banana combined with the number 1 (icons/banana-one.svg).

Banana One is a small, frequently used tool beside busy advertising interfaces. Light neutral surfaces, dark ink and banana yellow make the product recognizable without turning the popup into a campaign. The page's hostname and saved-edit count make each opening feel tied to the user's current work.

The interface is compact, direct, and calmly commercial. Use one strong edit action, then keep saved text editable in place. The same colors and controls carry into the in-page editor.

**Key Characteristics:**
- Light neutral backgrounds (#FAFAFA), dark ink (#18181B), one banana-yellow action color (#FACC15), neutral grey (#71717A) for secondary text.
- Site-aware context with clear counts.
- Compact controls with generous spacing between tasks.
- Slogan: “One extension. Endless possibilities.”.

## Colors

Brand palette: Primary #FACC15, Dark #18181B, Light #FAFAFA, Neutral #71717A.

### Primary
- **Banana** (#FACC15): Main edit and apply actions. Dark text on this accent has about 12:1 contrast.

### Secondary
- **Leaf Green** (#3E6B52): Successful state and working-page indicator.

### Neutral
- **Dark** (#18181B): Primary text.
- **Neutral** (#71717A): Secondary labels; about 4.6:1 against Light #FAFAFA (WCAG AA).
- **Light** (#FAFAFA): Popup and editor surface.
- **Clean Panel** (#FFFFFF): Saved edit rows and textarea.
- **Soft Line** (#E4E4E7): Card and section boundaries.
- **Control Line** (#71717A): Input and secondary button boundaries; at least 3.22:1 against current surfaces.
- **Banana Borders** (#CA8A04 / #A16207): Primary action edges in default and hover states.
- **Panel Hover** (#F4F4F5): Neutral hover for secondary controls.
- **Error Clay** (#A34439): Error state text.
- **Focus Blue** (#245B88): Keyboard focus outline.

**The One Banana Action Rule.** Reserve the muted banana-yellow fill for the current primary action and Apply controls. Keep dark ink on yellow for readable contrast.

## Typography

**Display Font:** Inter or Geist when installed, falling back to the native UI stack (fonts are not bundled).
**Body Font:** Same stack.
**Character:** Familiar, clear, and compact at browser-popup size. Avoid display styling that competes with page content.

### Hierarchy
- **Title** (720, 15px, 1.2): Product name. Section headings use 13px.
- **Body** (400, 13px, 1.45): Saved text and action labels.
- **Label** (650, 11px): Context and brand slogan.
- **Support** (400, 12px): Field labels, hostname, and help text.

## Layout

The popup is 360px wide with 18px internal padding. The brand bar leads into current-page context, a full-width primary action, and saved edits. Saved rules stack vertically and remain independently editable. The popup scrolls vertically when the list exceeds its 620px maximum height. The FB Ads tab can expand the popup to 800px so all campaign columns fit in view; the Basic tab remains compact.

## Elevation & Depth

Use tonal paper and panel separation as the default. A soft offset shadow lifts only the in-page editor over the host webpage.

### Shadow Vocabulary
- **Editor float** (0 12px 34px #24251f2b): Keeps the in-page editor legible above dense page content.

## Shapes

Buttons use square corners. Inputs use 4px corners and the floating editor uses an 8px corner. Borders stay restrained, with a stronger line only on interactive controls.

## Scrollbars

Use a thin square banana-gold thumb on a pale paper track, with a darker gold hover state. Apply the treatment to the popup and text fields so scrolling feels part of the same interface.

## Components

### Buttons
- **Primary action:** Square corners, banana-yellow fill, ink text, 44px minimum height. Hover shifts to a slightly deeper yellow, active moves down by 1px, keyboard focus receives a blue outline.
- **Secondary action:** White surface, control line, ink text, square corners. Apply uses primary fill.

### Inputs
- **Saved text and editor fields:** White surface, control line, 4px radius, 8–10px inset. Selection uses banana wash. Focus uses a 3px blue outline.

### Page Context
- **Style:** Quiet white-tinted strip with hostname, working-state dot, and saved edit count. Hostnames truncate without pushing the count offscreen.

## Do's and Don'ts

### Do
- Keep the host page visible as the user's main workspace.
- Name the current site and saved-edit count in the popup.
- State when a replacement is local and when the target needs to be selected again.

### Don't
- Add invented pricing, testimonials, or claims.
- Use the banana fill on every button.
- Use decorative gradients or emoji as interface icons.
