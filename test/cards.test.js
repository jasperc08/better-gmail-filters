const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { testCase, printSummary } = require('./test-harness');

// Record card structure without pretending to render the Gmail UI.
function recordingWidget(type) {
  const node = { type, children: [] };
  const proxy = new Proxy(node, {
    get(target, method) {
      if (typeof method !== 'string' || Object.hasOwn(target, method)) return target[method];
      if (method === 'build') return () => target;
      if (method.startsWith('set')) return value => { target[method] = value; return proxy; };
      if (method.startsWith('add')) return (...values) => { target.children.push(values); return proxy; };
      return target[method];
    }
  });
  return proxy;
}

const context = {
  CardService: new Proxy({
    SelectionInputType: { RADIO_BUTTON: 'radio', DROPDOWN: 'dropdown', CHECK_BOX: 'checkbox' },
    TextButtonStyle: { FILLED: 'filled' }
  }, { get: (target, name) => target[name] || (() => recordingWidget(name)) }),
  listUserLabels_: () => [{ id: 'Label_1', name: 'Clients' }],
  getCurrentMessageAddresses_: () => ({ from: ['sender@example.com'], to: ['team@example.com'], cc: ['team@example.com'] }),
  getDashboardMergeEligibility_: () => ({ from: true, to: false }),
  getAuthorizationUrl_: () => ''
};
vm.createContext(context);
['Constants.gs', 'Helpers.gs', 'Cards.gs'].forEach(file => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../AppsScript', file), 'utf8'), context);
});
function nodes(value) {
  if (!value || typeof value !== 'object') return [];
  return [value, ...Object.values(value).flatMap(nodes)];
}

testCase('create form uses one prefilled editable address and no stale address parameter', () => {
  const all = nodes(context.buildCreateFilterCard_({ address: 'sender@example.com', direction: 'from' }));
  const inputs = all.filter(node => node.setFieldName === 'manualAddress');
  assert.strictEqual(inputs.length, 1);
  assert.strictEqual(inputs[0].setValue, 'sender@example.com');
  assert(!all.some(node => node.setFieldName === 'address'));
  const action = all.find(node => node.setFunctionName === 'createFilterFromForm');
  assert.strictEqual(action.setParameters.address, undefined);
  assert(all.some(node => node.children?.some(item => item[0] === 'Label and archive up to 100 matching messages')));
});

testCase('message card deduplicates recipients across To and Cc', () => {
  const all = nodes(context.buildMessageCard_({}));
  assert.strictEqual(all.filter(node => node.setText === 'team@example.com').length, 1);
});

testCase('expanded rules escape markup and preserve eligible merge actions', () => {
  const group = { key: 'g', label: 'Clients', from: ['<b>name</b>', 'other'], to: ['team'], labelColor: {} };
  const before = JSON.stringify(group);
  const all = nodes(context.buildExpandedGroupCard_(group));
  assert(all.some(node => node.setText === '&lt;b&gt;name&lt;/b&gt;\nother'));
  assert(all.some(node => node.setText === 'Merge senders'));
  assert(!all.some(node => node.setText === 'Merge recipients'));
  assert.strictEqual(JSON.stringify(group), before);
});

testCase('authorization errors are displayed as escaped text', () => {
  const all = nodes(context.buildAuthorizationCard_({ message: '<b>failure</b>' }));
  assert(all.some(node => node.setText === '&lt;b&gt;failure&lt;/b&gt;'));
});

printSummary('card structure suite');
