(() => {
  const entries = new Map();
  let host;
  let layer;
  let sequence = 0;

  function textElement(element) {
    if (!(element instanceof Element) || element.closest('[data-tamplebanana-root], script, style, textarea, input, [contenteditable]')) return null;
    if (!element.children.length) return element;
    const text = element.textContent.trim();
    const leaves = [...element.querySelectorAll('*')].filter((child) =>
      !child.children.length && child.textContent.trim() === text && !child.closest('script, style, textarea, [contenteditable]'));
    return leaves.length === 1 ? leaves[0] : null;
  }

  function ensureLayer() {
    if (host?.isConnected) return;
    host = document.createElement('div');
    host.dataset.tamplebananaRoot = 'text-overlays';
    host.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;width:0!important;height:0!important;overflow:visible!important;z-index:2147483647!important;pointer-events:none!important;';
    const shadow = host.attachShadow({ mode: 'closed' });
    layer = document.createElement('div');
    layer.style.cssText = 'all:initial;position:fixed;inset:0;width:0;height:0;overflow:visible;pointer-events:none;';
    shadow.append(layer);
    document.documentElement.append(host);
  }

  function layout(entry) {
    if (!entry.element.isConnected || !entry.overlay.isConnected) return;
    const elementRect = entry.element.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(entry.element);
    const textRect = [...range.getClientRects()].find((rect) => rect.width > 0 && rect.height > 0) || elementRect;
    if (elementRect.width <= 0 || elementRect.height <= 0 || textRect.width <= 0 || textRect.height <= 0) {
      entry.overlay.hidden = true;
      return;
    }
    entry.overlay.hidden = false;
    // Anchor to the rendered text fragment rather than its often taller or
    // center-aligned wrapper (common in Meta's campaign table headers).
    entry.overlay.style.setProperty('left', `${textRect.left}px`, 'important');
    entry.overlay.style.setProperty('top', `${textRect.top}px`, 'important');
    entry.overlay.style.setProperty('width', `${textRect.width}px`, 'important');
    entry.overlay.style.setProperty('min-height', `${textRect.height}px`, 'important');
  }

  function refresh() {
    for (const entry of entries.values()) layout(entry);
  }

  function remove(id) {
    const entry = entries.get(id);
    if (!entry) return;
    if (entry.element.getAttribute('data-banana-render') === entry.marker) {
      entry.element.removeAttribute('data-banana-render');
      entry.element.removeAttribute('data-banana-value');
    }
    for (const [property, original] of Object.entries(entry.originalStyles || {})) {
      if (entry.element.style.getPropertyValue(property) !== entry.appliedStyles?.[property] ||
          entry.element.style.getPropertyPriority(property) !== 'important') continue;
      if (original.value) entry.element.style.setProperty(property, original.value, original.priority);
      else entry.element.style.removeProperty(property);
    }
    entry.overlay.remove();
    entries.delete(id);
    if (!entries.size) {
      host?.remove();
      host = undefined;
      layer = undefined;
    }
  }

  function canApply(target) {
    const element = textElement(target);
    return !!element && element.getBoundingClientRect().width > 0;
  }

  function apply(target, rule) {
    const element = textElement(target);
    if (!element || typeof rule.text !== 'string') return false;
    if (rule.text === element.textContent.trim()) { remove(rule.id); return true; }

    let entry = entries.get(rule.id);
    if (entry && entry.element !== element) { remove(rule.id); entry = undefined; }
    if (!entry) {
      if (!canApply(element)) return false;
      ensureLayer();
      const marker = `banana-${++sequence}`;
      const overlay = document.createElement('span');
      overlay.dataset.bananaReplacement = marker;
      overlay.setAttribute('aria-hidden', 'true');
      overlay.style.cssText = 'all:initial!important;position:fixed!important;display:block!important;box-sizing:border-box!important;margin:0!important;padding:0!important;border:0!important;overflow:visible!important;pointer-events:none!important;z-index:2147483647!important;white-space:normal!important;';
      const style = getComputedStyle(element);
      const visualStyle = {};
      for (const property of [
        'font-family', 'font-size', 'font-weight', 'font-style', 'font-variant', 'font-stretch',
        'line-height', 'letter-spacing', 'word-spacing', 'color', '-webkit-text-fill-color',
        '-webkit-text-stroke-color', 'text-shadow', 'text-decoration', 'text-decoration-color',
        'text-decoration-style', 'text-transform', 'text-align', 'white-space', 'direction',
        'writing-mode', 'word-break', 'overflow-wrap', 'opacity'
      ]) {
        const value = style.getPropertyValue(property);
        if (value) visualStyle[property] = value;
      }
      // The measured text rect is already the visible text's start position;
      // reapplying centered alignment would shift the replacement a second time.
      visualStyle['text-align'] = style.direction === 'rtl' ? 'right' : 'left';
      visualStyle.color = style.color;
      visualStyle['-webkit-text-fill-color'] = style.color;
      for (const [property, value] of Object.entries(visualStyle)) overlay.style.setProperty(property, value, 'important');
      overlay.style.setProperty('white-space', 'nowrap', 'important');
      overlay.style.setProperty('overflow-wrap', 'normal', 'important');
      overlay.style.setProperty('word-break', 'normal', 'important');
      const originalStyles = {};
      for (const property of ['color', '-webkit-text-fill-color', '-webkit-text-stroke-color', 'text-shadow', 'text-decoration-color']) {
        originalStyles[property] = { value: element.style.getPropertyValue(property), priority: element.style.getPropertyPriority(property) };
      }
      entry = { element, target, marker, overlay, visualStyle, originalStyles, appliedStyles: {} };
      entries.set(rule.id, entry);
      layer.append(overlay);
    }

    if (element.getAttribute('data-banana-render') !== entry.marker) element.setAttribute('data-banana-render', entry.marker);
    if (element.getAttribute('data-banana-value') !== rule.text) element.setAttribute('data-banana-value', rule.text);
    if (entry.overlay.textContent !== rule.text) entry.overlay.textContent = rule.text;
    for (const [property, value] of Object.entries({
      color: 'transparent', '-webkit-text-fill-color': 'transparent',
      '-webkit-text-stroke-color': 'transparent', 'text-shadow': 'none',
      'text-decoration-color': 'transparent'
    })) {
      const previousApplied = entry.appliedStyles[property];
      if (previousApplied !== undefined && element.style.getPropertyValue(property) !== previousApplied) {
        entry.originalStyles[property] = {
          value: element.style.getPropertyValue(property),
          priority: element.style.getPropertyPriority(property)
        };
      }
      element.style.setProperty(property, value, 'important');
      entry.appliedStyles[property] = element.style.getPropertyValue(property);
    }
    for (const [property, value] of Object.entries(entry.visualStyle)) entry.overlay.style.setProperty(property, value, 'important');
    // Apply these after copied styles on every render; the source element's
    // white-space value can otherwise overwrite nowrap and wrap the new text.
    entry.overlay.style.setProperty('white-space', 'nowrap', 'important');
    entry.overlay.style.setProperty('overflow-wrap', 'normal', 'important');
    entry.overlay.style.setProperty('word-break', 'normal', 'important');
    // Keep our glyph aligned when the page moves or a framework rerenders it.
    layout(entry);
    return true;
  }

  function retain(ids) {
    for (const id of entries.keys()) if (!ids.has(id)) remove(id);
  }

  function resolve(rule) {
    const entry = entries.get(rule.id);
    if (!entry) return null;
    try {
      if (entry.target?.isConnected && entry.target.matches(rule.selector)) return entry.target;
      if (entry.element.isConnected && entry.element.matches(rule.selector)) return entry.element;
      const matches = document.querySelectorAll(rule.selector);
      if (!entry.element.isConnected && matches.length === 1 &&
          matches[0].tagName === entry.element.tagName &&
          matches[0].getAttribute('role') === entry.element.getAttribute('role')) return matches[0];
    } catch {}
    return null;
  }

  function valueFor(element) {
    const leaf = textElement(element);
    return leaf?.getAttribute('data-banana-value') ?? leaf?.textContent ?? element.textContent;
  }

  window.addEventListener('scroll', refresh, true);
  window.addEventListener('resize', refresh);
  globalThis.TampleOverlay = { apply, canApply, remove, retain, resolve, textElement, valueFor, refresh };
})();
