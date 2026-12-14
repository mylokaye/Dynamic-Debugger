const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../Chrome-Edge/sidepanel.js'), 'utf8');
const query = source.slice(source.indexOf('let queryNumber'), source.indexOf('// A window-wide'));

test('Detect recovers from an unresponsive page and ignores stale replies', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const replies = [];
  const results = [];
  const noop = () => {};
  const tab = { id: 1, url: 'https://example.org/' };
  const context = {
    setTimeout, clearTimeout, activeTabId: tab.id, activeTabUrl: tab.url,
    extensionEnabled: true, CONFIG: { MESSAGE_TYPES: { GET_FORM_INFO: 'get' } },
    chrome: { runtime: {}, tabs: {
      query: (_, callback) => callback([tab]),
      sendMessage: (_, message, reply) => replies.push(reply)
    } },
    syncProgress: noop, scanLookup: noop, updateCacheStatusUI: noop,
    updateFormId: (id, message) => results.push(id || message),
    formIdButton: { focus: noop }
  };
  vm.runInNewContext(query, context);
  context.queryFormInfo(true, true);
  t.mock.timers.tick(5000);
  assert.match(results[0], /timed out/);
  context.queryFormInfo(true, true);
  replies[1]({ formIdDetected: true, formId: 'current' });
  replies[0]({ formIdDetected: true, formId: 'stale' });
  t.mock.timers.tick(5000);
  assert.deepEqual(results.slice(1), ['current']);
});

test('a hidden debug copy never becomes another source field', () => {
  const script = fs.readFileSync(path.join(__dirname, '../Chrome-Edge/content-script.js'), 'utf8');
  const refresh = script.slice(script.indexOf('function refreshHiddenFields()'), script.indexOf('function showHiddenFields()'));
  const fields = [];
  const anchor = {
    isConnected: true,
    insertAdjacentElement(_, copy) { fields.push(copy); }
  };
  fields.push({ closest: () => null });
  const context = {
    extensionEnabled: true, hiddenFieldsEnabled: true, hiddenFieldLabels: new Map(),
    CONFIG: { SELECTORS: {} }, debugSelector: '[data-d365-debug-hidden-field="true"]',
    getFieldContainer: () => ({ querySelectorAll: () => fields.slice() }),
    getHiddenFieldLabelAnchor: field => field === fields[0] ? anchor : field,
    createHiddenFieldDebugElement: () => ({
      ...anchor, closest(selector) { return selector === context.debugSelector ? this : null; }
    }),
    updateHiddenFieldDebugValues() {}
  };
  vm.runInNewContext(refresh, context);
  for (let i = 0; i < 10; i++) context.refreshHiddenFields();
  assert.equal(fields.length, 2);
  assert.equal(context.hiddenFieldLabels.size, 1);
});
