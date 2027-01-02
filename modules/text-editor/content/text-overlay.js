(() => {
  // Shows a replacement by changing the page's own text nodes, so it scrolls, wraps and hides like the text it replaces.
  // Only nodeValue changes: replacing nodes would break the rendering of pages built with React and the like.
  const entries = new Map(); // rule id -> { element, target, active, source, text, values, fights }
  const nodes = new WeakMap(); // text node -> { original, value, name, fights }: what the page wrote there and what we wrote over it
  const ownText = new WeakSet(); // elements edited without what is in them, such as a name with a badge behind it
  const MAX_FIGHTS = 50;
  const NOT_TEXT = 'script, style, textarea, input, select, button, iframe, [contenteditable]';

  const NOT_NAME = '[data-tamplebanana-root], svg, script, style, textarea, [contenteditable]';

  const originalOf = (node) => nodes.get(node)?.value === node.nodeValue ? nodes.get(node).original : node.nodeValue;
  const bare = (text) => text.replace(/\s+/g, '');

  // The text nodes and line breaks of an element, in order.
  function pieces(element) {
    if (ownText.has(element)) return [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE || node.tagName === 'BR');
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      (node) => /^(svg|script|style)$/i.test(node.tagName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT); // an icon's title is not on the page
    const list = [];
    while (walker.nextNode()) if (walker.currentNode.nodeType === Node.TEXT_NODE || walker.currentNode.tagName === 'BR') list.push(walker.currentNode);
    return list;
  }
  const isText = (piece) => piece.nodeType === Node.TEXT_NODE;

  // What the operator reads: in an element with parts (links, bold), spaces as the browser shows them and <br> as a new line.
  function read(element, valueOf) {
    if (!element.children.length) return [...element.childNodes].filter(isText).map(valueOf).join('').trim();
    return pieces(element).map((piece) => isText(piece) ? valueOf(piece).replace(/\s+/g, ' ') : '\n').join('').replace(/ *\n */g, '\n').replace(/ +/g, ' ').trim();
  }
  const textOf = (element) => read(element, (node) => node.nodeValue);
  const originalText = (element) => read(element, originalOf);

  // The element whose text is edited: one piece of text, or a line or paragraph with only inline parts in it.
  function textElement(element) {
    if (!(element instanceof Element) || element.closest('[data-tamplebanana-root], script, style, textarea, input, [contenteditable]')) return null;
    if (!element.children.length) return element;
    const text = element.textContent.trim();
    const leaves = [...element.querySelectorAll('*')].filter((child) =>
      !child.children.length && child.textContent.trim() === text && !child.closest('script, style, textarea, [contenteditable]'));
    if (leaves.length === 1) return leaves[0];
    const inline = !element.querySelector(NOT_TEXT) && [...element.querySelectorAll('*')].every((child) => /^(inline|contents)/.test(getComputedStyle(child).display));
    if (!inline && ![...element.childNodes].some((node) => isText(node) && node.nodeValue.trim())) return null;
    if (inline) ownText.delete(element);
    else ownText.add(element);
    return element;
  }

  // The text the page itself put in root, or null when nothing in it is edited.
  function sourceText(root) {
    const all = pieces(root).filter(isText);
    return all.some((node) => originalOf(node) !== node.nodeValue) ? all.map(originalOf).join('') : null;
  }

  // For the scripts that read names and figures from the page: never what the user made them say.
  const pageText = (element) => sourceText(element) ?? element.textContent;

  // Splits the new text over the page's text nodes: words that stay keep their place, so links and bold stay on them, and
  // new words go where the words they replace were. Punctuation counts as a word of its own.
  function distribute(list, text) {
    const values = list.map(() => '');
    const old = list.flatMap((piece, at) => isText(piece) ? [...originalOf(piece).matchAll(/[\p{L}\p{M}\p{N}]+|\S/gu)].map(([word]) => ({ word, at })) : [{ word: '\n', at }]);
    const now = [...text.matchAll(/([^\S\n]*)(\n|[\p{L}\p{M}\p{N}]+|\S)/gu)].map(([, space, word]) => ({ space, word }));
    const firstText = list.findIndex(isText);
    let start = 0;
    while (start < old.length && start < now.length && old[start].word === now[start].word) start++;
    let tail = 0;
    while (tail < old.length - start && tail < now.length - start && old.at(-1 - tail).word === now.at(-1 - tail).word) tail++;
    const pairs = []; // [old index, new index] of the words that stay
    for (let i = 0; i < start; i++) pairs.push([i, i]);
    const a = old.slice(start, old.length - tail);
    const b = now.slice(start, now.length - tail);
    if (a.length * b.length <= 1e6) { // ponytail: a longer rewrite all goes to one place; a linear-space diff if that matters
      const length = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
      for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
        length[i][j] = a[i].word === b[j].word ? length[i + 1][j + 1] + 1 : Math.max(length[i + 1][j], length[i][j + 1]);
      }
      for (let i = 0, j = 0; i < a.length && j < b.length;) {
        if (a[i].word === b[j].word) pairs.push([start + i++, start + j++]);
        else if (length[i + 1][j] >= length[i][j + 1]) i++;
        else j++;
      }
    }
    for (let i = tail; i > 0; i--) pairs.push([old.length - i, now.length - i]);
    pairs.push([old.length, now.length]);

    let current = firstText; // where the last word went
    const depth = list.map((piece) => { let steps = 0; for (let up = piece; (up = up.parentElement);) steps++; return steps; });
    const put = ({ space, word }, at) => {
      values[depth[at] < depth[current] ? at : current] += space; // the spaces around a link stay outside it
      values[at] += word;
      current = at;
    };
    let [i, j] = [0, 0];
    for (const [oldEnd, newEnd] of pairs) {
      const replaced = old.slice(i, oldEnd).find(({ at }) => isText(list[at]))?.at;
      for (; j < newEnd; j++) put(now[j], replaced ?? current);
      if (oldEnd < old.length) {
        const { at } = old[oldEnd];
        if (isText(list[at])) put(now[newEnd], at);
        else current = Math.max(current, list.findIndex((piece, index) => index > at && isText(piece))); // the <br> itself is that new line
      }
      [i, j] = [oldEnd + 1, newEnd + 1];
    }
    // The spaces around the whole text are the page's.
    const all = list.filter(isText).map(originalOf).join('');
    values[firstText] = all.match(/^\s*/)[0] + values[firstText];
    if (all.trim()) values[current] += all.match(/\s*$/)[0];
    return values;
  }

  // Puts the page's own text back.
  function restore(element) {
    for (const node of pieces(element).filter(isText)) {
      const original = originalOf(node);
      if (node.nodeValue !== original) node.nodeValue = original;
      nodes.delete(node);
    }
  }

  function remove(id) {
    const entry = entries.get(id);
    if (entry?.active) restore(entry.element);
    entries.delete(id);
  }

  const activeEntries = () => [...entries].filter(([, entry]) => entry.active);
  // The element around this one that is edited as a whole, with its rule.
  function owner(element) {
    const [id, entry] = activeEntries().find(([, item]) => item.element.contains(element)) || [];
    return entry && { id, element: entry.element };
  }
  // The rules that edit a part of this element.
  const insideIds = (element) => activeEntries().filter(([, entry]) => entry.element !== element && element.contains(entry.element)).map(([id]) => id);

  function apply(target, rule) {
    let entry = entries.get(rule.id);
    const element = entry?.active && entry.target === target && entry.element.isConnected ? entry.element : textElement(target);
    if (!element || typeof rule.text !== 'string') return false;
    const source = originalText(element);
    if (rule.text.trim() === source) { remove(rule.id); return true; }
    if (entry && entry.element !== element) { remove(rule.id); entry = undefined; }
    if (!entry) entries.set(rule.id, entry = { element, target, active: false, fights: 0 });
    // The page shows something else there now, such as the next heading in a bar that follows the scrolling: leave that alone.
    if (rule.originalText && bare(source) !== bare(rule.originalText)) {
      if (entry.active) restore(element);
      entry.active = false;
      return false;
    }
    // Two rules for one text would overwrite each other forever: the first one stays.
    if (activeEntries().some(([id, item]) => id !== rule.id && (item.element.contains(element) || element.contains(item.element)))) return false;
    // A page, or another Banana tool, that keeps putting the same text back wins in the end; otherwise the tab would hang.
    if (entry.fights > MAX_FIGHTS) return false;

    const list = pieces(element);
    if (!list.some(isText)) return false;
    const same = entry.active && entry.source === source && entry.text === rule.text && entry.values.length === list.length;
    const values = same ? entry.values : distribute(list, rule.text);
    if (list.every((piece, index) => !isText(piece) || piece.nodeValue === values[index])) { Object.assign(entry, { active: true, source, text: rule.text, values }); return true; }
    Object.assign(entry, { active: true, source, text: rule.text, values, fights: same ? entry.fights + 1 : 0 });
    list.forEach((piece, index) => {
      if (!isText(piece) || piece.nodeValue === values[index]) return;
      nodes.set(piece, { original: originalOf(piece), value: values[index] });
      piece.nodeValue = values[index];
    });
    return true;
  }

  // Names: each rule covers every text node that holds exactly its original text. roots: what to look through.
  function spread(rules, roots) {
    const wanted = new Map(rules.map((rule) => [bare(rule.originalText), rule.text]));
    let shown = 0;
    for (const root of roots) {
      if (!isText(root) && root.nodeType !== Node.ELEMENT_NODE) continue;
      if ((isText(root) ? root.parentElement : root)?.closest(NOT_NAME) !== null) continue;
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
        (node) => isText(node) ? NodeFilter.FILTER_ACCEPT : node.matches(NOT_NAME) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP);
      for (let node = isText(root) ? root : walker.nextNode(); node; node = walker.nextNode()) {
        const original = originalOf(node);
        const state = nodes.get(node);
        const text = original.trim() && wanted.get(bare(original));
        if (typeof text !== 'string' || !original.trim()) {
          if (!state?.name) continue;
          nodes.delete(node);
          if (node.nodeValue !== original) node.nodeValue = original;
          continue;
        }
        if (activeEntries().some(([, entry]) => entry.element.contains(node))) continue; // has an edit of its own
        shown++;
        const value = original.match(/^\s*/)[0] + text + original.match(/\s*$/)[0];
        if (node.nodeValue === value) continue;
        const fights = state?.value === value ? state.fights + 1 : 0;
        if (fights > MAX_FIGHTS) continue;
        nodes.set(node, { original, value, name: true, fights });
        node.nodeValue = value;
      }
    }
    return shown;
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

  globalThis.TampleOverlay = { apply, spread, remove, retain, resolve, textElement, textOf, originalText, sourceText, pageText, owner, insideIds, bare };
})();
