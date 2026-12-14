/**
 * sidepanel.js — Renders extension status and detected Form ID.
 * Config is loaded from config.js before this file.
 */

const lookup = document.getElementById("lookup");
const lookupStatus = document.getElementById("lookup-status");
const lookupRow = document.getElementById("lookup-row");
const lookupValues = document.getElementById("lookup-values");
const lookupFields = document.getElementById("lookup-fields");
const lookupActions = document.getElementById("lookup-actions");
const refreshLookup = document.getElementById("lookup-refresh");
const populate = document.getElementById("lookup-run");
const tabs = [...document.querySelectorAll('[role="tab"]')];
const debuggerPanel = document.getElementById("debugger");
let scanNumber = 0;
const progressBox = document.getElementById("lookup-progress");
const progressText = document.getElementById("progress-text");
const progressAction = document.getElementById("progress-action");
let progressTimer;
let progressRequest = 0;
let currentProgress = null;

function renderProgress(progress) {
  currentProgress = progress;
  progressBox.hidden = !progress;
  progressAction.textContent = progress?.running ? "Stop" : "Dismiss";
  const text = progress?.text || "";
  if (progressText.textContent !== text) progressText.textContent = text;
}

async function syncProgress(type = CONFIG.MESSAGE_TYPES.LOOKUP_PROGRESS) {
  clearTimeout(progressTimer);
  const request = ++progressRequest;
  const tabId = activeTabId;
  if (!extensionEnabled || !CONFIG.isLookupUrl(activeTabUrl)) {
    renderProgress(null);
    return;
  }
  try {
    const response = await chrome.tabs.sendMessage(tabId, {type, id: currentProgress?.id});
    if (request !== progressRequest || tabId !== activeTabId) return;
    const finished = currentProgress?.running && !response?.progress?.running;
    renderProgress(response?.progress || null);
    if (currentProgress?.running) {
      progressTimer = setTimeout(syncProgress, CONFIG.LOOKUP.progressMs);
    } else if (finished && !lookup.hidden) {
      scanLookup();
    }
  } catch {
    if (request === progressRequest) renderProgress(null);
  }
}

progressAction.addEventListener("click", () => {
  syncProgress(currentProgress?.running ? CONFIG.MESSAGE_TYPES.STOP_LOOKUP : CONFIG.MESSAGE_TYPES.DISMISS_LOOKUP);
});

function selectTool(selected) {
  for (const tab of tabs) {
    tab.setAttribute("aria-selected", String(tab === selected));
    tab.tabIndex = tab === selected ? 0 : -1;
  }
  lookup.hidden = selected === tabs[0];
  debuggerPanel.hidden = !lookup.hidden;
  scanLookup();
}

for (const tab of tabs) {
  tab.addEventListener("click", () => selectTool(tab));
  tab.addEventListener("keydown", event => {
    const next = {ArrowLeft: 1, ArrowRight: 1, Home: 0, End: 1};
    if (!Object.hasOwn(next, event.key)) return;
    event.preventDefault();
    const index = event.key.startsWith("Arrow") ? 1 - tabs.indexOf(tab) : next[event.key];
    tabs[index].focus();
  });
}

function updatePopulate() {
  const single = lookupRow.selectedOptions[0]?.dataset.single === "true";
  const multiple = single && /[\r\n\t]/.test(lookupValues.value.trim());
  document.querySelector('label[for="lookup-values"]').textContent = single ? "Name" : "Names, one per line";
  lookupValues.rows = single ? 2 : 7;
  lookupValues.setCustomValidity(multiple ? "Enter one name for this lookup." : "");
  if (!lookupFields.hidden && !refreshLookup.disabled) {
    lookupStatus.textContent = multiple ? "Enter one name for this lookup."
      : single ? "Enter one exact name. Clear any existing selection on the form first."
      : "Uses the first available exact match. Review records before saving.";
  }
  populate.disabled = multiple || !lookupRow.value || !lookupValues.value.trim() || refreshLookup.disabled;
}

// Static content scripts do not attach retroactively to already-open tabs.
// Probe the isolated world first, then target that exact document so a navigation
// cannot redirect the injection or install a second set of observers.
async function reconnectLookup(tabId, request) {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (tab?.id !== tabId || !CONFIG.isLookupUrl(tab.url) || request !== scanNumber) return;
  const [probe] = await chrome.scripting.executeScript({
    target: {tabId},
    func: () => ({origin: location.origin, loaded: typeof bulkLookup !== "undefined"})
  });
  if (!probe?.documentId || probe.result?.origin !== new URL(tab.url).origin ||
      probe.result.loaded || request !== scanNumber) return;

  const files = chrome.runtime.getManifest().content_scripts[0].js;
  await chrome.scripting.executeScript({
    target: {tabId, documentIds: [probe.documentId]},
    files
  });
}

async function requestRows(tabId, request, reconnect) {
  const scan = () => chrome.tabs.sendMessage(tabId, {type: CONFIG.MESSAGE_TYPES.OPEN_LOOKUP}, {frameId: 0});
  try {
    const response = await scan();
    if (response != null || !reconnect) return response;
  } catch (error) {
    if (!reconnect) throw error;
  }
  await reconnectLookup(tabId, request);
  if (request === scanNumber) return scan();
}

function displayLookupActions(empty) {
  const message = document.getElementById("lookup-empty-message");
  message.hidden = !empty;
  message.textContent = empty ? "No field detected" : "";
  lookupActions.classList.toggle("empty-state", empty);
  lookupActions.classList.toggle("panel-header", !empty);
  lookupActions.hidden = false;
  lookupFields.hidden = populate.hidden = empty;
}

async function scanLookup(reconnect = false) {
  const request = ++scanNumber;
  if (lookup.hidden) return;
  if (!extensionEnabled) {
    lookupFields.hidden = lookupActions.hidden = true;
    lookupStatus.textContent = "Enable extension features in Settings to import names.";
    return;
  }
  lookupFields.hidden = true;
  refreshLookup.disabled = false;
  if (!CONFIG.isLookupUrl(activeTabUrl)) {
    displayLookupActions(true);
    lookupStatus.textContent = getMessage("lookupWrongPage", "Open a Dynamics form field to fill.");
    return;
  }
  lookupRow.replaceChildren(new Option("Choose a lookup", ""));
  refreshLookup.disabled = true;
  updatePopulate();
  try {
    const result = await requestRows(activeTabId, request, reconnect);
    if (request !== scanNumber) return;
    if (result?.running) {
      lookupActions.hidden = true;
      lookupStatus.textContent = "Filling the selected field…";
      return;
    }
    if (!Array.isArray(result?.rows)) {
      displayLookupActions(true);
      lookupStatus.textContent = "The page isn’t ready. Choose Refresh when the form loads.";
      return;
    }
    result.rows.forEach(({id, name, focused, single}, index) => {
      const option = new Option((index + 1) + " · " + name, id);
      option.dataset.single = String(single);
      lookupRow.add(option);
      if (focused || result.rows.length === 1) lookupRow.value = id;
    });
    displayLookupActions(!result.rows.length);
    if (!result.rows.length) lookupStatus.textContent = getMessage("lookupWrongPage", "Open a Dynamics form field to fill.");
  } catch {
    if (request !== scanNumber) return;
    displayLookupActions(true);
    lookupStatus.textContent = reconnect
      ? "Couldn’t connect. Check Dynamic Debugger’s site access for this Dynamics tab, then choose Refresh."
      : getMessage("lookupUnavailable", "Open a Dynamics form field to fill.");
  } finally {
    if (request === scanNumber) {
      refreshLookup.disabled = false;
      updatePopulate();
    }
  }
}


refreshLookup.addEventListener("click", () => {
  if (!CONFIG.isLookupUrl(activeTabUrl)) {
    queryFormInfo();
    return;
  }
  scanLookup(true);
});
lookupRow.addEventListener("change", updatePopulate);
lookupValues.addEventListener("input", updatePopulate);
populate.addEventListener("click", async () => {
  refreshLookup.disabled = true;
  updatePopulate();
  try {
    const result = await chrome.tabs.sendMessage(activeTabId, {
      type: CONFIG.MESSAGE_TYPES.RUN_LOOKUP, rowId: lookupRow.value, text: lookupValues.value
    });
    if (result?.started === true) {
      lookupStatus.textContent = "Review the selected records before saving.";
      await syncProgress();
      progressBox.scrollIntoView({block: "nearest"});
      refreshLookup.disabled = false;
      lookupRow.value = "";
      return;
    }
    lookupStatus.textContent = "Lookup changed or busy. Choose Refresh and check the row.";
  } catch {
    lookupStatus.textContent = getMessage("lookupUnavailable", "Open a Dynamics form field to fill.");
  }
  refreshLookup.disabled = false;
  lookupRow.value = "";
});

const formRefresh = document.getElementById("form-refresh");
const formMessage = document.getElementById("form-empty-message");
formRefresh.addEventListener("click", () => {
  formMessage.textContent = "Looking for a form…";
  formRefresh.disabled = true;
  queryFormInfo(extensionEnabled, true);
});

const formIdButton = document.getElementById("form-id");
const formIdValue = document.getElementById("form-id-value");
const formIdLabel = document.getElementById("form-id-label");
const cacheStatus = document.getElementById("cache-status");
const extensionDetails = document.getElementById("extension-details");
const versionElement = document.getElementById("extension-version");
const extensionInfoButton = document.getElementById("extension-info");
const extensionToggle = document.getElementById("extension-toggle");
const extensionToggleLabel = document.getElementById("extension-toggle-label");
const extensionToggleState = document.getElementById("extension-toggle-state");
let extensionEnabled = CONFIG.DEFAULTS.EXTENSION_ENABLED;
let activeTabId = null;
let activeTabUrl;

/**
 * Returns a localized message with a stable English fallback.
 *
 * @param {string} name - Message key from _locales
 * @param {string} fallback - English fallback used if a locale entry is missing
 * @returns {string}
 */
function getMessage(name, fallback) {
  return chrome.i18n.getMessage(name) || fallback;
}

document.documentElement.lang = chrome.i18n.getUILanguage();
document.title = getMessage("extensionName", "Dynamic Debugger");
extensionToggleLabel.textContent = getMessage("extensionToggleLabel", "Extension features");
formIdLabel.textContent = getMessage("formIdLabel", "Form ID:");
formIdButton.title = getMessage("copyFormId", "Copy Form ID");
extensionDetails.setAttribute("aria-label", getMessage("extensionDetails", "Extension details"));
extensionInfoButton.textContent = getMessage("openSupport", "Open support");
extensionInfoButton.setAttribute("aria-label", getMessage("openSupport", "Open support"));
versionElement.textContent = `V ${chrome.runtime.getManifest().version}`;

/**
 * Returns a validated extension state from a storage result.
 *
 * @param {Object} data - Storage result
 * @returns {boolean}
 */
function getStoredExtensionEnabled(data) {
  const storedValue = data[CONFIG.STORAGE_KEYS.EXTENSION_ENABLED];
  return typeof storedValue === "boolean"
    ? storedValue
    : CONFIG.DEFAULTS.EXTENSION_ENABLED;
}

/**
 * Updates the toggle, state text, and cache status for the extension state.
 *
 * @param {boolean} enabled - Whether extension features are enabled
 * @returns {void}
 */
function updateExtensionStateUI(enabled) {
  extensionEnabled = enabled;
  extensionToggle.checked = enabled;
  extensionToggleState.textContent = enabled
    ? getMessage("enabled", "Enabled")
    : getMessage("disabled", "Disabled");
  extensionToggle.title = enabled
    ? getMessage("disableFeatures", "Disable extension features")
    : getMessage("enableFeatures", "Enable extension features");
  updateCacheStatusUI();
}

/** Reports the bypass marker on the current supported tab without assuming success. */
function updateCacheStatusUI() {

  let status = CONFIG.CACHE_STATUS.DISABLED;

  if (extensionEnabled) {
    if (activeTabUrl === undefined) {
      status = CONFIG.CACHE_STATUS.CHECKING;
    } else if (!CONFIG.isDynamicsMarketingUrl(activeTabUrl)) {
      status = null;
    } else {
      status = CONFIG.hasCacheBypass(activeTabUrl)
        ? CONFIG.CACHE_STATUS.SET
        : CONFIG.CACHE_STATUS.INACTIVE;
    }
  }

  cacheStatus.hidden = !status;
  cacheStatus.textContent = status ? getMessage(status.message, status.fallback) : "";
  cacheStatus.classList.toggle("is-disabled", status !== CONFIG.CACHE_STATUS.SET);
}

/**
 * Reads the persisted extension state.
 *
 * @param {(enabled: boolean) => void} callback - State callback
 * @returns {void}
 */
function readExtensionState(callback) {
  chrome.storage.local.get([CONFIG.STORAGE_KEYS.EXTENSION_ENABLED], (data) => {
    if (chrome.runtime.lastError) {
      console.error(
        `%c${CONFIG.LOGGING.PREFIX}%c Extension state could not be read. ${chrome.runtime.lastError.message}`,
        CONFIG.LOGGING.PREFIX_STYLE,
        CONFIG.LOGGING.MESSAGE_STYLE
      );
      callback(CONFIG.DEFAULTS.EXTENSION_ENABLED);
      return;
    }

    callback(getStoredExtensionEnabled(data));
  });
}

/**
 * Updates the detected Form ID without changing the row structure.
 *
 * @param {string|null} formId - Detected Dynamics Form ID
 */
function updateFormId(formId, message = "") {
  formRefresh.disabled = false;
  formIdButton.classList.remove("is-copied");
  const empty = document.getElementById("form-empty");
  empty.hidden = Boolean(formId) || !extensionEnabled;
  if (!empty.hidden) formMessage.textContent = message || getMessage("noFormDetected", "No form detected");
  formIdValue.textContent = formId || "";
  formIdButton.hidden = !formId;
  document.getElementById("form-hint").textContent = !extensionEnabled ? ""
    : formId ? "Select the Form ID to copy it. Hidden fields are outlined in green on the page."
    : "Open a Dynamics Journeys form to inspect its ID and hidden fields.";
}

/**
 * Queries the active tab for its detected Dynamics Form ID.
 */
let queryNumber = 0;
let formQueryTimer;
function queryFormInfo(enabled = extensionEnabled, manual = false) {
  const request = ++queryNumber;
  clearTimeout(formQueryTimer);
  formQueryTimer = setTimeout(() => {
    ++queryNumber; // Ignore late replies, including the manual injection fallback.
    updateFormId(null, "Form scan timed out. Try Refresh when the page responds.");
  }, 5000);

  function finish(formId, message) {
    clearTimeout(formQueryTimer);
    updateFormId(formId, message);
  }

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const error = chrome.runtime.lastError;
    if (request !== queryNumber) return;
    if (error || !tabs[0] || typeof tabs[0].id !== "number") {
      renderProgress(null);
      activeTabId = null;
      activeTabUrl = null;
      lookupValues.value = "";
      scanLookup();
      updateCacheStatusUI();
      finish(null, manual ? "Cannot inspect this page." : "");
      return;
    }

    if (activeTabId !== tabs[0].id || activeTabUrl !== (tabs[0].url || null)) {
      renderProgress(null);
      lookupValues.value = "";
      updateFormId(null);
    }
    activeTabId = tabs[0].id;
    activeTabUrl = tabs[0].url || null;
    syncProgress();
    scanLookup();
    updateCacheStatusUI();

    if (!enabled) {
      finish(null);
      return;
    }

    chrome.tabs.sendMessage(tabs[0].id, { type: CONFIG.MESSAGE_TYPES.GET_FORM_INFO }, async (response) => {
      const error = chrome.runtime.lastError;
      if (request !== queryNumber) return;
      if (manual && (error || !response)) {
        // A tab opened before installation may have no content script.
        try {
          const [frame] = await chrome.scripting.executeScript({
            target: {tabId: tabs[0].id},
            args: [CONFIG.SELECTORS.FORM_ID_CONTAINER],
            func: selector => document.querySelector(selector)?.getAttribute("data-form-id") ?? null
          });
          if (request !== queryNumber) return;
          const id = frame.result;
          finish(id === null ? null : id || getMessage("unknown", "Unknown"));
          if (id !== null) formIdButton.focus();
        } catch {
          if (request === queryNumber) finish(null, "Cannot inspect this page. Check site access.");
        }
        return;
      }
      if (error || !response || response.extensionEnabled === false || response.formIdDetected !== true) {
        finish(null);
        return;
      }

      finish(response.formId || getMessage("unknown", "Unknown"));
      if (manual) formIdButton.focus();
    });
  });
}

// A window-wide side panel can outlive the document and the active tab.
chrome.tabs.onActivated.addListener(() => queryFormInfo());
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (tabId !== activeTabId) return;
  if (change.status === "loading" || change.url) {
    lookupValues.value = "";
    lookupFields.hidden = lookupActions.hidden = true;
    updateFormId(null);
  }
  if (change.status || change.url) queryFormInfo();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local" || !changes[CONFIG.STORAGE_KEYS.EXTENSION_ENABLED]) return;
  updateExtensionStateUI(getStoredExtensionEnabled({
    [CONFIG.STORAGE_KEYS.EXTENSION_ENABLED]: changes[CONFIG.STORAGE_KEYS.EXTENSION_ENABLED].newValue
  }));
  queryFormInfo();
});

/**
 * Refreshes the active tab after a successful feature-state change.
 * Restricted browser pages may reject the reload, which is safe to ignore.
 *
 * @returns {void}
 */
function refreshActiveTab() {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    if (chrome.runtime.lastError || !tabs[0] || typeof tabs[0].id !== "number") return;

    chrome.tabs.reload(tabs[0].id, {}, () => {
      if (chrome.runtime.lastError) {
        console.error(
          `%c${CONFIG.LOGGING.PREFIX}%c ${getMessage("reloadError", "The current page could not be refreshed.")} ${chrome.runtime.lastError.message}`,
          CONFIG.LOGGING.PREFIX_STYLE,
          CONFIG.LOGGING.MESSAGE_STYLE
        );
      }
    });
  });
}

formIdButton.addEventListener("click", () => {
  const formId = formIdValue.textContent;
  if (!formId || formIdButton.hidden || formIdButton.classList.contains("is-copied")) return;

  navigator.clipboard.writeText(formId).then(() => {
    if (formIdValue.textContent !== formId) return;
    const originalFormId = formId;
    formIdValue.textContent = getMessage("copied", "Copied");
    formIdButton.classList.add("is-copied");

    setTimeout(() => {
      if (!formIdButton.classList.contains("is-copied")) return;
      formIdValue.textContent = originalFormId;
      formIdButton.classList.remove("is-copied");
    }, 1000);
  }).catch((error) => {
    console.error(
      `%c${CONFIG.LOGGING.PREFIX}%c ${getMessage("formIdCopyError", "Form ID could not be copied.")} ${error.message || String(error)}`,
      CONFIG.LOGGING.PREFIX_STYLE,
      CONFIG.LOGGING.MESSAGE_STYLE
    );
  });
});

extensionInfoButton.addEventListener("click", () => {
  chrome.tabs.create({ url: CONFIG.URLS.SUPPORT }, () => {
    if (chrome.runtime.lastError) {
      console.error(
        `%c${CONFIG.LOGGING.PREFIX}%c ${getMessage("supportOpenError", "Support page could not be opened.")} ${chrome.runtime.lastError.message}`,
        CONFIG.LOGGING.PREFIX_STYLE,
        CONFIG.LOGGING.MESSAGE_STYLE
      );
    }
  });
});

extensionToggle.disabled = true;

readExtensionState((enabled) => {
  updateExtensionStateUI(enabled);
  extensionToggle.disabled = false;
  queryFormInfo(enabled);
});

extensionToggle.addEventListener("change", () => {
  const nextEnabled = extensionToggle.checked;
  const previousEnabled = extensionEnabled;
  extensionToggle.disabled = true;

  chrome.storage.local.set({
    [CONFIG.STORAGE_KEYS.EXTENSION_ENABLED]: nextEnabled
  }, () => {
    if (chrome.runtime.lastError) {
      console.error(
        `%c${CONFIG.LOGGING.PREFIX}%c ${getMessage("toggleSaveError", "Extension setting could not be saved.")} ${chrome.runtime.lastError.message}`,
        CONFIG.LOGGING.PREFIX_STYLE,
        CONFIG.LOGGING.MESSAGE_STYLE
      );
      updateExtensionStateUI(previousEnabled);
      extensionToggle.disabled = false;
      return;
    }

    updateExtensionStateUI(nextEnabled);
    extensionToggle.disabled = false;
    queryFormInfo(nextEnabled);
    refreshActiveTab();
  });
});
