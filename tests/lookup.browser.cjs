// Run with Playwright and Chromium installed: node --test tests/lookup.browser.cjs
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {chromium} = require('playwright');
const path = require('node:path');

async function fixture(t, host, markup) {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH});
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/*', route => route.fulfill({contentType: 'text/html', body: markup}));
  await page.goto('https://' + host);
  await page.addScriptTag({path: path.resolve(__dirname, '../Chrome-Edge/config.js')});
  await page.evaluate(() => Object.assign(CONFIG.LOOKUP, {stableMs: 20, pollMs: 10, searchMs: 500}));
  await page.addScriptTag({path: path.resolve(__dirname, '../Chrome-Edge/bulk-lookup.js')});
  return page;
}

async function fill(page, id, text) {
  const result = await page.evaluate(([id, text]) => bulkLookup.start(id, text), [id, text]);
  assert.ok(result.started);
  await page.waitForFunction(() => !bulkLookup.getProgress().progress.running, null, {timeout: 3000});
  return page.evaluate(() => bulkLookup.getProgress().progress.text);
}

test('Journeys matches by label and verifies the selected record on an embedded form', async t => {
  const page = await fixture(t, 'example.org', `
    <input role="combobox"><input class="lookup-behavior">
    <form class="marketingForm">
      <div class="lookupFormFieldBlock">
        <label for="currency">Currency</label><input id="currency" class="lookup-behavior">
        <ul role="listbox" hidden><li data-value="record"><div role="option">British Pound</div></li></ul>
      </div>
      <div class="lookupFormFieldBlock"><input class="lookup-behavior" readonly></div>
      <div class="lookupFormFieldBlock" data-d365-debug-hidden-field="true"><input class="lookup-behavior"></div>
    </form>`);
  await page.evaluate(() => {
    const input = document.querySelector('#currency');
    const list = document.querySelector('ul');
    input.oninput = () => { list.hidden = !input.value; };
    list.onmousedown = e => {
      input.dataset.value = e.target.closest('li').dataset.value;
      input.value = e.target.textContent;
      list.hidden = true;
    };
  });
  const rows = await page.evaluate(() => bulkLookup.scan().rows);
  assert.equal(rows.length, 1);
  const [{id, name, single}] = rows;
  assert.equal(name, 'Currency');
  assert.ok(single);
  assert.equal(await page.evaluate(id => bulkLookup.start(id, 'Euro\nBritish Pound').started, id), false);
  assert.match(await fill(page, id, 'Pound'), /No exact match/);
  assert.match(await fill(page, id, 'british pound'), /1 added/);
  assert.equal(await page.locator('#currency').getAttribute('data-value'), 'record');
  assert.match(await fill(page, id, 'Euro'), /Clear the existing lookup/);
  assert.equal(await page.locator('#currency').inputValue(), 'British Pound');
});

test('CRM multi-value picker retains previous choices and skips duplicates', async t => {
  const page = await fixture(t, 'example.crm.dynamics.com', `
    <div class="ms-BasePicker-text"><button aria-label="Remove Existing"></button>
      <input class="ms-BasePicker-input" role="combobox" aria-controls="choices">
    </div><div id="choices"></div>`);
  await page.evaluate(() => {
    const input = document.querySelector('input');
    const list = document.querySelector('#choices');
    input.oninput = () => {
      const option = document.createElement('div');
      option.role = 'option';
      option.textContent = input.value;
      option.onclick = () => {
        const chip = document.createElement('button');
        chip.ariaLabel = 'Remove ' + input.value;
        input.before(chip);
        input.value = '';
        list.replaceChildren();
      };
      list.replaceChildren(option);
    };
  });
  const [row] = await page.evaluate(() => bulkLookup.scan().rows);
  assert.equal(row.single, false);
  assert.match(await fill(page, row.id, 'Existing\nA\nB\na'), /2 added · 3 of 3 checked/);
  assert.equal(await page.locator('button').count(), 3);
});

test('single CRM lookup accepts a matching record tag after input replacement', async t => {
  const page = await fixture(t, 'example.crm4.dynamics.com', `
    <div data-id="owner.lookupContainer">
      <input role="combobox" aria-label="Owner" data-id="owner.lookup-text-input" aria-controls="results">
    </div>
    <div id="results" hidden><div role="option"><span data-id="primaryfield">Alex</span> (User)</div></div>`);
  await page.evaluate(() => {
    const input = document.querySelector('input');
    const list = document.querySelector('#results');
    input.oninput = () => { list.hidden = false; };
    list.onclick = () => {
      const tag = document.createElement('span');
      tag.dataset.id = 'owner.selected_tag';
      tag.textContent = 'Alex';
      input.replaceWith(tag);
      list.hidden = true;
    };
  });
  const [row] = await page.evaluate(() => bulkLookup.scan().rows);
  assert.equal(row.single, true);
  assert.match(await fill(page, row.id, 'Alex'), /1 added/);
});
