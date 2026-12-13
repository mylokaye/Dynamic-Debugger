// Runs in the top document's isolated world, independently of the side panel.
const bulkLookup = (() => {
  const { picker, unavailable, pollMs, stableMs, searchMs, verifyMs } = CONFIG.LOOKUP;
  const visible = el => el.checkVisibility({visibilityProperty:true, opacityProperty:true}) && el.getClientRects().length;
  const pickerBox = input => input.isConnected && input.matches(picker) && visible(input)
    && !input.readOnly && !input.closest(unavailable) && input.closest(".ms-BasePicker-text");
  const key = text => text.trim().replace(/\s+/g, " ").toLowerCase();
  const poll = () => new Promise(resolve => setTimeout(resolve, pollMs));

  function names(text) {
    const unique = new Map();
    for (const part of text.split(/[\r\n\t]+/)) {
      const value = part.trim();
      if (value && !unique.has(key(value))) unique.set(key(value), value);
    }
    return [...unique.values()];
  }

  function field(input) {
    for (let row = input.parentElement; row; row = row.parentElement) {
      if (row.querySelectorAll(picker).length > 1) break;
      const fields = row.querySelectorAll('input[aria-label="Field selector"]');
      if (fields.length === 1 && fields[0].value) return fields[0].value;
    }
    return input.getAttribute("aria-label") || input.placeholder || "Lookup";
  }

  // Dynamics appends a record type to the search result, but searches by name.
  function sameName(label, value) {
    return label === key(value) || label.replace(/\s+\([^()]+\)$/, "") === key(value);
  }

  function chips(input) {
    const box = input.closest(".ms-BasePicker")
      || input.closest(".ms-BasePicker-text");
    const remove = [...box.querySelectorAll('button[aria-label^="Remove "]')];
    if (remove.length) return remove.map(button => key(button.getAttribute("aria-label").slice(7)));
    return [...box.querySelectorAll(".ms-PickerItem-container, .ms-TagItem, [role=listitem]")]
      .map(el => key(el.innerText.split("\n")[0]));
  }

  function typeQuery(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
    input.dispatchEvent(new Event("input", {bubbles:true}));
  }

  function suggestions(input) {
    const id = input.getAttribute("aria-controls");
    if (!id || input.getAttribute("aria-busy") === "true") return [];
    const list = document.getElementById(id);
    if (!list || list.closest('[aria-busy="true"]') || list.querySelector('[role=progressbar]')) return [];
    return [...list.querySelectorAll('[role=option]')].filter(visible);
  }

  async function add({input, name, url, box}, value, signal) {
    const valid = () => location.href === url && pickerBox(input) === box && field(input) === name;
    function check() {
      signal.throwIfAborted();
      if (!valid()) throw Error("Lookup changed or unavailable. Refresh the list.");
    }
    check();
    const previous = chips(input);
    if (previous.some(label => sameName(label, value))) return "Already selected";
    if (input.value) throw Error("Clear the lookup search first");
    input.focus();
    input.click();
    check();
    if (input.value || document.activeElement !== input) throw Error("Search interrupted");

    // A picker can still show the previous query's list when the search begins.
    const stale = new Map(suggestions(input).map(option => [option, option.textContent]));
    let signature, since;
    // The side panel may retain OS focus while the picker is the active page element.
    let hadFocus = document.hasFocus();
    const deadline = Date.now() + searchMs;
    typeQuery(input, value);
    while (Date.now() < deadline) {
      await poll();
      if (signal.aborted && valid() && input.value === value) typeQuery(input, "");
      check();
      if (input.value !== value || document.activeElement !== input || document.hidden || (hadFocus && !document.hasFocus())) {
        throw Error("Search interrupted");
      }
      hadFocus ||= document.hasFocus();
      const options = suggestions(input);
      if (!options.length || options.every(option => stale.get(option) === option.textContent)) {
        if (!options.length) stale.clear();
        signature = null;
        continue;
      }
      stale.clear();
      const labels = options.map(option => key(option.textContent));
      const current = JSON.stringify([input.getAttribute("aria-controls"), labels,
        options.map(option => !!option.closest(unavailable))]);
      if (signature !== current) {
        signature = current;
        since = Date.now();
      }
      if (Date.now() - since < stableMs) continue;
      const matches = options.filter((option, i) => sameName(labels[i], value));
      if (!matches.length) continue;
      if (chips(input).join("\n") !== previous.join("\n")) throw Error("Selections changed — check the lookup");
      const first = matches.find(option => !option.closest(unavailable));
      if (!first) {
        typeQuery(input, "");
        return "No available exact match";
      }
      first.click();
      const verifyUntil = Date.now() + verifyMs;
      while (Date.now() < verifyUntil) {
        await poll();
        check();
        const after = chips(input);
        if (!input.value && after.length > previous.length && previous.every(label => after.includes(label))
            && after.some(label => sameName(label,value))) return {matches: matches.length};
      }
      throw Error("Selection unverified — check the lookup");
    }
    typeQuery(input, "");
    return "No exact match returned";
  }

  let targets = new Map();
  let progress = null;
  let controller;

  function close() {
    controller?.abort();
    progress = null;
    targets.clear();
  }

  function scan() {
    if (controller) return {opened: true, running: true};
    targets.clear();
    const rows = [];
    for (const input of document.querySelectorAll(picker)) {
      const box = pickerBox(input);
      if (!box) continue;
      const id = crypto.randomUUID();
      const name = field(input);
      targets.set(id, {input, name, url: location.href, box});
      rows.push({id, name, focused: input === document.activeElement});
    }
    return {opened: true, rows};
  }

  function start(rowId, text) {
    const row = targets.get(rowId);
    if (controller || !row || typeof text !== "string" || !text.trim()
        || location.href !== row.url || pickerBox(row.input) !== row.box || field(row.input) !== row.name) {
      return {started: false};
    }
    controller = new AbortController();
    run(row, names(text), controller.signal);
    return {started: true};
  }

  // Retain only this tab's latest result while the side panel is closed.
  function getProgress(type, id) {
    if (progress && progress.id === id) {
      if (type === CONFIG.MESSAGE_TYPES.STOP_LOOKUP) controller?.abort();
      if (type === CONFIG.MESSAGE_TYPES.DISMISS_LOOKUP && !controller) progress = null;
    }
    return {progress};
  }

  async function run(row, items, signal) {
    const status = {id: crypto.randomUUID(), running: true, text: ""};
    progress = status;
    let done = 0, added = 0;
    const notes = [];
    try {
      for (const item of items) {
        status.text = (done+1)+" of "+items.length+" · "+item;
        const result = await add(row, item, signal);
        if (typeof result === "string") {
          notes.push(item+" — "+result);
        } else {
          added++;
          if (result.matches > 1) notes.push(item+" — Selected first available of "+result.matches+" matches");
        }
        done++;
      }
    } catch (error) {
      notes.push(items[done]+" — "+(signal.aborted ? "Stopped" : error.message));
    } finally {
      status.text = [added+" added · "+done+" of "+items.length+" checked · "+(items.length-done)+" outstanding", ...notes].join("\n");
      controller = null;
      status.running = false;
    }
  }

  return {scan, start, close, getProgress};
})();
