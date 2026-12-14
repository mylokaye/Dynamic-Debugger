// Runs in the top document's isolated world, independently of the side panel.
const bulkLookup = (() => {
  const { picker, unavailable, pollMs, stableMs, searchMs, verifyMs } = CONFIG.LOOKUP;
  const visible = el => el.checkVisibility({visibilityProperty:true, opacityProperty:true}) && el.getClientRects().length;
  const journeys = 'form.marketingForm .lookupFormFieldBlock input.lookup-behavior';
  const crmLookup = 'input[role="combobox"][data-id*="LookupResultsDropdown" i], input[role="combobox"][data-id*="lookup-text-input" i]';
  const candidates = CONFIG.isCrmUrl(location.href)
    ? [picker, crmLookup, journeys].join(", ") : journeys;

  function pickerBox(input) {
    if (!input.isConnected || !input.matches(candidates) || !visible(input) || input.readOnly
        || input.closest(unavailable) || input.closest('[aria-readonly="true"], [data-d365-debug-hidden-field]')) return null;
    if (input.matches(journeys)) return input.closest(".lookupFormFieldBlock");
    if (input.matches(picker)) return input.closest(".ms-BasePicker-text");
    return input.closest('[data-id$="lookupContainer" i], [data-id$=".fieldControl" i]') || input.parentElement;
  }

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
    if (!input.matches(picker)) {
      return input.labels?.[0]?.textContent.trim() || input.getAttribute("aria-label")
        || input.title || input.placeholder || input.name || "Lookup";
    }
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

  function selectedRecord(box) {
    return box.querySelector('[data-id*="selected_tag" i], [data-id*="selectedrecord" i]');
  }

  function suggestions(input) {
    if (input.matches(journeys)) {
      return [...input.closest(".lookupFormFieldBlock").querySelectorAll(
        '[role=listbox] [data-value] [role=option], [role=listbox] [role=option][data-value]'
      )].filter(visible);
    }
    const id = input.getAttribute("aria-controls") || input.getAttribute("aria-owns");
    if (!id || input.getAttribute("aria-busy") === "true") return [];
    const list = document.getElementById(id);
    if (!list || list.closest('[aria-busy="true"]') || list.querySelector('[role=progressbar]')) return [];
    return [...list.querySelectorAll('[role=option]')].filter(visible);
  }

  async function add({input, name, url, box, single}, value, signal) {
    const valid = () => location.href === url && pickerBox(input) === box && field(input) === name;
    function check() {
      signal.throwIfAborted();
      if (!valid()) throw Error("Lookup changed or unavailable. Refresh the list.");
    }
    check();
    const marketing = input.matches(journeys);
    const previous = single ? [] : chips(input);
    if (single && (input.value || input.dataset.value || selectedRecord(box))) {
      if (marketing && input.dataset.value && key(input.value) === key(value)) return "Already selected";
      throw Error("Clear the existing lookup before filling it");
    }
    if (previous.some(label => sameName(label, value))) return "Already selected";
    if (input.value) throw Error("Clear the lookup search first");
    // Chrome can leave focus in the side panel. Journeys opens its menu
    // from the focus handler even when this input is already the active element.
    if (marketing && !document.hasFocus()) window.focus();
    input.focus();
    if (marketing && !document.hasFocus()) {
      input.dispatchEvent(new FocusEvent("focus"));
      input.dispatchEvent(new FocusEvent("focusin", {bubbles:true}));
    }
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
      const labels = options.map(option => {
        const primary = option.querySelector('[data-id*="primaryfield" i]');
        return key(primary?.textContent || option.textContent);
      });
      const current = JSON.stringify([input.getAttribute("aria-controls"), labels,
        options.map(option => !!option.closest(unavailable))]);
      if (signature !== current) {
        signature = current;
        since = Date.now();
      }
      if (Date.now() - since < stableMs) continue;
      const matches = options.filter((option, i) => sameName(labels[i], value));
      if (!matches.length) continue;
      if (!single && chips(input).join("\n") !== previous.join("\n")) throw Error("Selections changed — check the lookup");
      const first = matches.find(option => !option.closest(unavailable));
      if (!first) {
        typeQuery(input, "");
        return "No available exact match";
      }
      const record = marketing && first.closest("[data-value]").dataset.value;
      const label = labels[options.indexOf(first)];
      if (marketing) {
        // Journeys commits the record on mouse down. A plain click leaves only text.
        if (!record) throw Error("Missing Dynamics record value");
        first.dispatchEvent(new MouseEvent("mousedown", {bubbles:true, cancelable:true, button:0}));
      } else {
        first.click();
      }
      const verifyUntil = Date.now() + verifyMs;
      while (Date.now() < verifyUntil) {
        await poll();
        if (single && !marketing) {
          // CRM may replace the search input with a selected record tag.
          signal.throwIfAborted();
          if (!box.isConnected || location.href !== url) throw Error("Lookup changed during selection");
          const tag = selectedRecord(box);
          if (tag && visible(tag) && sameName(key(tag.innerText), value)) return {matches: matches.length};
          continue;
        }
        check();
        if (marketing) {
          if (input.dataset.value === record && key(input.value) === label) return {matches: matches.length};
          continue;
        }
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
    for (const input of document.querySelectorAll(candidates)) {
      const box = pickerBox(input);
      if (!box) continue;
      const id = crypto.randomUUID();
      const name = field(input);
      const single = !input.matches(picker);
      targets.set(id, {input, name, url: location.href, box, single});
      rows.push({id, name, single, focused: input === document.activeElement});
    }
    return {opened: true, rows};
  }

  function start(rowId, text) {
    const row = targets.get(rowId);
    if (controller || !row || typeof text !== "string" || !text.trim()
        || location.href !== row.url || pickerBox(row.input) !== row.box || field(row.input) !== row.name) {
      return {started: false};
    }
    const items = names(text);
    if (!items.length || (row.single && items.length !== 1)) return {started: false};
    controller = new AbortController();
    run(row, items, controller.signal);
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
