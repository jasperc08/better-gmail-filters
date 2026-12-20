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
      if (method === 'popToRoot') return () => proxy;
      if (['updateCard', 'pushCard'].includes(method)) return value => { target.children.push([value]); return proxy; };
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

['Utils.gs', 'GmailApi.gs', 'Code.gs'].forEach(file => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../AppsScript', file), 'utf8'), context);
});

function mailboxTest(name, run) {
  testCase(name, () => {
    const calls = [];
    const filters = [];
    const labels = [{ id: 'Label_1', name: 'Clients & Co', type: 'user' },
      { id: 'TRASH', name: 'Trash', type: 'system' }];
    context.Gmail = { Users: {
      Labels: {
        list() { calls.push('labels'); return { labels }; },
        create(body) {
          calls.push('create label');
          const label = { ...body, id: 'Label_2', type: 'user' };
          labels.push(label);
          return label;
        }
      },
      Settings: { Filters: {
        list() { calls.push('filters'); return { filter: filters }; },
        create(body) { calls.push('save'); filters.push({ ...body, id: 'saved' }); }
      } }
    } };
    function submit(fields) {
      const formInputs = {};
      for (const [key, value] of Object.entries({ manualAddress: 'a@example.com', ...fields })) {
        formInputs[key] = { stringInputs: { value: [value] } };
      }
      return context.createFilterFromForm({ commonEventObject: { formInputs } });
    }
    run({ calls, filters, labels, submit });
  });
}

mailboxTest('dashboard skips unused labels and reads fresh data on reload', ({ calls, filters, labels }) => {
  filters.push({ criteria: { subject: 'receipt' }, action: { addLabelIds: ['Label_1'] } });
  context.buildDashboardCard_();
  assert.deepStrictEqual(calls, ['filters']);
  filters.push({ criteria: { from: 'a@example.com' }, action: { addLabelIds: ['Label_1'] } });
  const card = nodes(context.refreshDashboard());
  assert(card.some(n => String(n.setText).includes('Clients &amp; Co')));
  labels[0].name = 'Renamed';
  assert(nodes(context.refreshDashboard()).some(n => String(n.setText).includes('Renamed')));
  assert.deepStrictEqual(calls.slice(1), ['filters', 'labels', 'filters', 'labels']);
});

mailboxTest('existing label validated once and saved rule shown from Gmail', ({ calls, submit }) => {
  const card = nodes(submit({ labelId: 'Label_1' }));
  assert.deepStrictEqual(calls, ['labels', 'save', 'filters']);
  assert(card.some(n => n.setText === 'a@example.com'));
  assert(card.some(n => String(n.setText).includes('Clients &amp; Co')));
});

mailboxTest('deleted and system labels cannot receive new rules', ({ calls, submit }) => {
  for (const labelId of ['Label_gone', 'TRASH']) {
    assert.match(submit({ labelId }).setNotification.setText, /could not be found/);
  }
  assert.deepStrictEqual(calls, ['labels', 'labels']);
});

mailboxTest('new label is fetched after creation and displayed immediately', ({ calls, submit }) => {
  const card = nodes(submit({ newLabelName: 'Orders' }));
  assert.deepStrictEqual(calls, ['create label', 'save', 'filters', 'labels']);
  assert(card.some(n => String(n.setText).includes('Orders')));
});

testCase('opening a group reads filters once and still shows the eligible merge action', () => {
  let reads = 0;
  context.listRawFilters_ = () => {
    reads++;
    return ['a', 'b'].map(id => ({
      id, criteria: { from: id + '@example.com' }, action: { addLabelIds: ['Label_1'] }
    }));
  };
  context.getLabelMap_ = () => ({ Label_1: 'Clients' });
  const result = context.expandDashboardGroup({ parameters: { expandedGroup: 'Label_1::inbox::normal-spam' } });
  assert.strictEqual(reads, 1);
  assert(result.setNavigation);
  assert(nodes(result)
    .some(node => node.setText === 'Merge senders'));
});

testCase('refresh failure retains the completed operation notification', () => {
  context.buildDashboardCard_ = () => { throw Error('quota'); };
  context.mergeAllAddressFiltersSafely_ = () => ({ message: 'Merged two rules.' });
  assert.match(context.mergeAllDashboardFilters().setNotification.setText, /Merged two rules.*Reload/);
});

printSummary('card structure suite');
