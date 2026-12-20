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
      if (method === 'popToRoot' || method === 'popCard') return () => proxy;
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
['Constants.gs', 'Helpers.gs', 'Cards.gs', 'Code.gs'].forEach(file => {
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
  assert(all.some(node => node.children?.some(item => item[0] === 'Apply change to 100 matches.')));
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

['Utils.gs', 'GmailApi.gs'].forEach(file => {
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../AppsScript', file), 'utf8'), context);
});

function mailboxTest(name, run) {
  testCase(name, () => {
    const calls = [];
    const filters = [];
    const cache = new Map();
    context.CacheService = { getUserCache: () => ({
      get: key => cache.get(key) || null,
      put(key, value, seconds) { cache.set(key, value); cache.seconds = seconds; },
      remove: key => cache.delete(key)
    }) };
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
        create(body) { calls.push('save'); filters.push({ ...body, id: 'saved' }); return filters.at(-1); }
      } }
    } };
    function submit(fields) {
      const formInputs = {};
      for (const [key, value] of Object.entries({ direction: 'from', inbox: 'skip', manualAddress: 'a@example.com', ...fields })) {
        if (value !== undefined) formInputs[key] = { stringInputs: { value: [value] } };
      }
      return context.createFilterFromForm({ commonEventObject: { formInputs } });
    }
    run({ calls, filters, labels, submit, cache });
  });
}

function selected(card, field) {
  const input = nodes(card).find(node => node.setFieldName === field);
  return input.children.find(item => item[2])?.[1];
}

function save(fields) {
  const formInputs = Object.fromEntries(Object.entries(fields).map(([key, value]) =>
    [key, { stringInputs: { value: [value] } }]));
  return context.saveFilterPreferences({ commonEventObject: { formInputs } });
}

mailboxTest('preferences persist per account and message actions override the default direction', () => {
  const accounts = [{}, {}];
  let account = 0;
  context.PropertiesService = { getUserProperties: () => ({
    getProperty: key => accounts[account][key],
    setProperty(key, value) { accounts[account][key] = value; }
  }) };
  assert(nodes(context.buildToolsCard_()).some(n => n.setFunctionName === 'showPreferencesCard'));
  assert.match(save({ direction: 'to', inbox: 'keep', applyExisting: 'true', neverSpam: 'true' }).setNotification.setText, /saved/);
  for (const card of [context.showPreferencesCard(), context.buildCreateFilterCard_({})]) {
    assert.strictEqual(selected(card, 'direction'), 'to');
    assert.strictEqual(selected(card, 'inbox'), 'keep');
    assert.strictEqual(selected(card, 'applyExisting'), 'true');
    assert.strictEqual(selected(card, 'neverSpam'), 'true');
  }
  assert.strictEqual(selected(context.buildCreateFilterCard_({ direction: 'from' }), 'direction'), 'from');
  account = 1;
  const fresh = context.buildCreateFilterCard_({});
  assert.strictEqual(selected(fresh, 'direction'), 'from');
  assert.strictEqual(selected(fresh, 'inbox'), 'skip');
  assert.strictEqual(selected(fresh, 'applyExisting'), undefined);
  assert.strictEqual(selected(fresh, 'neverSpam'), undefined);
  assert.strictEqual(selected(context.buildCreateFilterCard_({ direction: 'to' }), 'direction'), 'to');
  account = 0;
  save({ direction: 'from', inbox: 'skip' });
  assert.strictEqual(selected(context.showPreferencesCard(), 'neverSpam'), undefined);
  assert.strictEqual(selected(context.showPreferencesCard(), 'applyExisting'), undefined);
});

mailboxTest('one-off overrides clear preselected actions without changing the next filter', ({ submit, filters }) => {
  let saved;
  context.PropertiesService = { getUserProperties: () => ({
    getProperty: () => saved, setProperty(key, value) { saved = value; }
  }) };
  save({ direction: 'from', inbox: 'skip', applyExisting: 'true', neverSpam: 'true' });
  const original = saved;
  let searches = 0;
  context.Gmail.Users.Messages = { list() { searches++; return {}; } };
  submit({ direction: 'to', labelId: 'Label_1', inbox: 'keep' });
  assert.strictEqual(filters[0].criteria.to, 'a@example.com');
  assert.strictEqual(filters[0].action.removeLabelIds, undefined);
  assert.strictEqual(searches, 0);
  assert.strictEqual(saved, original);
  const next = context.buildCreateFilterCard_({});
  assert.strictEqual(selected(next, 'direction'), 'from');
  assert.strictEqual(selected(next, 'inbox'), 'skip');
  assert.strictEqual(selected(next, 'applyExisting'), 'true');
  assert.strictEqual(selected(next, 'neverSpam'), 'true');
});

mailboxTest('keeping Inbox leaves existing mail in place and limits Spam bypass to future mail', ({ submit, filters }) => {
  let batch;
  context.Gmail.Users.Messages = {
    list() { return { messages: [{ id: 'existing' }] }; },
    batchModify(body) { batch = body; }
  };
  submit({ inbox: 'keep', labelId: 'Label_1', applyExisting: 'true', neverSpam: 'true' });
  assert.deepStrictEqual([...filters[0].action.removeLabelIds], ['SPAM']);
  assert.deepStrictEqual([...batch.addLabelIds], ['Label_1']);
  assert.strictEqual(batch.removeLabelIds, undefined);
});

mailboxTest('unavailable preference storage leaves creation usable and reports failed saves', () => {
  context.PropertiesService = { getUserProperties() { throw Error('unavailable'); } };
  assert.strictEqual(selected(context.buildCreateFilterCard_({}), 'neverSpam'), undefined);
  assert.match(save({ direction: 'to', inbox: 'keep' }).setNotification.setText, /Could not save/);
  delete context.PropertiesService;
});

mailboxTest('missing or malformed choices cannot silently archive mail or create a label', ({ submit, calls }) => {
  for (const fields of [{ inbox: undefined }, { direction: undefined }, { direction: 'cc' }, { inbox: 'unknown' }]) {
    assert.match(submit({ newLabelName: 'Orders', ...fields }).setNotification.setText, /Reopen/);
  }
  assert.deepStrictEqual(calls, []);
});

mailboxTest('unconfirmed creation never starts backfill or retries a possibly completed write', ({ submit }) => {
  let attempts = 0, searches = 0;
  context.Gmail.Users.Messages = { list() { searches++; return {}; } };
  context.Gmail.Users.Settings.Filters.create = () => {
    if (++attempts === 1) throw Error('timeout');
    return {};
  };
  const fields = { labelId: 'Label_1', applyExisting: 'true' };
  assert.match(submit(fields).setNotification.setText, /Check Gmail filters/);
  assert.match(submit({ ...fields, newLabelName: 'Orders' }).setNotification.setText, /new label was created/);
  assert.strictEqual(attempts, 2);
  assert.strictEqual(searches, 0);
});

mailboxTest('batch timeout preserves filter success and reports uncertain message status', ({ submit, filters }) => {
  context.Gmail.Users.Messages = {
    list() { return { messages: [{ id: 'old' }] }; },
    batchModify() { throw Error('timeout'); }
  };
  const result = submit({ labelId: 'Label_1', applyExisting: 'true', neverSpam: 'true' });
  assert.match(result.setNotification.setText, /Filter created.*Could not confirm/);
  assert.strictEqual(filters.length, 1);
});

mailboxTest('all 16 saved combinations round trip through the rendered form and Gmail writes', ({ submit, filters }) => {
  let saved, batch, query;
  context.PropertiesService = { getUserProperties: () => ({
    getProperty: () => saved, setProperty(key, value) { saved = value; }
  }) };
  context.Gmail.Users.Messages = {
    list(user, options) { query = options.q; return { messages: [{ id: 'old' }] }; },
    batchModify(body) { batch = body; }
  };
  for (let mask = 0; mask < 16; mask++) {
    const direction = mask & 1 ? 'from' : 'to';
    const inbox = mask & 2 ? 'skip' : 'keep';
    const prefs = { direction, inbox };
    if (mask & 4) prefs.applyExisting = 'true';
    if (mask & 8) prefs.neverSpam = 'true';
    save(prefs);
    const card = context.buildCreateFilterCard_({});
    const fields = {};
    for (const key of ['direction', 'inbox', 'applyExisting', 'neverSpam']) {
      fields[key] = selected(card, key);
      assert.strictEqual(fields[key], prefs[key]);
    }
    query = batch = undefined;
    submit({ ...fields, labelId: 'Label_1' });
    const rule = filters.at(-1);
    assert.strictEqual(rule.criteria[direction], 'a@example.com');
    assert.deepStrictEqual([...(rule.action.removeLabelIds || [])],
      [...(mask & 2 ? ['INBOX'] : []), ...(mask & 8 ? ['SPAM'] : [])]);
    assert.strictEqual(query, mask & 4 ? direction + ':a@example.com' : undefined);
    assert.strictEqual(Boolean(batch), Boolean(mask & 4));
    if (batch) assert.deepStrictEqual([...(batch.removeLabelIds || [])], mask & 2 ? ['INBOX'] : []);
  }
  delete context.PropertiesService;
});

mailboxTest('nested rules show each label color and reuse missing details until Reload', ({ filters, labels }) => {
  labels.push({ id: 'parent', name: 'List & News', type: 'user', color: { backgroundColor: '#92d7e7' } });
  labels.push({ id: 'child', name: 'List & News/Work', type: 'user' });
  filters.push(rule('child'));
  const reads = [];
  context.Gmail.Users.Labels.get = (user, id) => {
    reads.push(id);
    return { color: { backgroundColor: reads.length === 1 ? '#484848' : '#008877' } };
  };
  function chip(card) {
    return nodes(card).find(n => String(n.setText).includes('List &amp; News')).setText;
  }
  const first = chip(context.buildDashboardCard_());
  assert.match(first, /#92d7e7.*List &amp; News.*#484848.*Work/);
  assert.match(chip(context.expandDashboardGroup({ parameters: { expandedGroup: 'child::inbox::normal-spam' } })), /#484848/);
  assert.deepStrictEqual(reads, ['child']);
  assert.match(chip(context.refreshDashboard()), /#008877/);
  assert.deepStrictEqual(reads, ['child', 'child']);
});

mailboxTest('failed color lookup still displays the rule and preserves reload pagination', ({ filters }) => {
  filters.push(rule('Label_1'));
  context.Gmail.Users.Labels.get = () => { throw Error('unavailable'); };
  const card = nodes(context.buildDashboardCard_());
  assert(card.some(n => String(n.setText).includes('Clients &amp; Co')));
  assert.strictEqual(card.find(n => n.setFunctionName === 'refreshDashboard').setParameters.page, '0');
});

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

function rule(id) {
  return { id, criteria: { from: id + '@example.com' }, action: { addLabelIds: [id] } };
}

mailboxTest('warm dashboard and form share labels but rules stay fresh, including on expiry', ({ calls, filters, cache }) => {
  filters.push(rule('Label_1'));
  context.buildDashboardCard_();
  assert.strictEqual(cache.seconds, 300);
  context.buildCreateFilterCard_({});
  filters[0].criteria.from = 'changed@example.com';
  assert(nodes(context.buildDashboardCard_()).some(n => n.setText === 'changed@example.com'));
  assert.deepStrictEqual(calls, ['filters', 'labels', 'filters']);
  cache.clear();
  context.buildCreateFilterCard_({});
  assert.strictEqual(calls.at(-1), 'labels');
});

mailboxTest('stale picker cannot save a deleted label and creation clears only display cache', ({ labels, submit, cache, calls }) => {
  context.buildCreateFilterCard_({});
  labels.shift();
  assert.match(submit({ labelId: 'Label_1' }).setNotification.setText, /could not be found/);
  assert(!calls.includes('save'));
  cache.set(context.MERGE_SNAPSHOT_CACHE_KEY_, 'undo');
  context.createUserLabel_('New');
  assert.strictEqual(cache.size, 1);
  assert.strictEqual(cache.get(context.MERGE_SNAPSHOT_CACHE_KEY_), 'undo');
  assert.strictEqual(context.listUserLabels_(true)[0].name, 'New');
});

mailboxTest('unavailable cache falls back to live labels', ({ calls, submit }) => {
  context.CacheService.getUserCache = () => { throw Error('unavailable'); };
  context.buildCreateFilterCard_({});
  submit({ labelId: 'Label_1' });
  assert.deepStrictEqual(calls, ['labels', 'labels', 'save', 'filters']);
});

mailboxTest('page controls traverse all groups and clamp after mailbox changes', ({ labels, filters, calls }) => {
  for (let i = 30; i >= 0; i--) {
    const id = 'L' + String(i).padStart(2, '0');
    labels.push({ id, name: id, type: 'user' });
    filters.push(rule(id));
  }
  const read = result => nodes(result).filter(n => n.setParameters?.expandedGroup)
    .map(n => n.setParameters.expandedGroup.split('::')[0]);
  const page = i => context.showDashboardPage({ commonEventObject: { parameters: { page: String(i) } } });
  const first = page(0), second = page(1), last = page(2);
  assert.deepStrictEqual([first, second, last].map(x => read(x).length), [15, 15, 1]);
  assert.deepStrictEqual([first, second, last].flatMap(read), filters.map(f => f.id).sort());
  assert(!nodes(first).some(n => n.setText === 'Previous'));
  assert(!nodes(last).some(n => n.setText === 'Next'));
  assert.deepStrictEqual(nodes(second).filter(n => n.setFunctionName === 'showDashboardPage').map(n => n.setParameters.page), ['0','2']);
  assert.deepStrictEqual(calls, ['filters','labels','filters','filters']);
  assert.deepStrictEqual(read(context.refreshDashboard({ parameters: { page: '1' } })), read(second));
  filters.length = 15;
  const reduced = page(2);
  assert.strictEqual(read(reduced).length, 15);
  assert(!nodes(reduced).some(n => n.setFunctionName === 'showDashboardPage'));
});

for (const direction of ['from', 'to']) {
  mailboxTest(direction + ' save shows the matching page and honors both optional actions', ({ filters, labels, submit }) => {
    for (let i = 0; i < 15; i++) {
      const id = 'A' + i;
      labels.push({ id, name: id, type: 'user' });
      filters.push(rule(id));
    }
    let query, batch;
    context.Gmail.Users.Messages = {
      list(user, options) { query = options.q; return { messages: [{ id: 'old' }] }; },
      batchModify(body) { batch = body; }
    };
    const result = submit({ direction, labelId: 'Label_1', applyExisting: 'true', neverSpam: 'true' });
    assert.strictEqual(query, direction + ':a@example.com');
    assert.strictEqual(filters.at(-1).criteria[direction], 'a@example.com');
    assert.deepStrictEqual([...filters.at(-1).action.removeLabelIds], ['INBOX','SPAM']);
    assert.deepStrictEqual([...batch.removeLabelIds], ['INBOX']);
    assert(nodes(result).some(n => n.setText === 'a@example.com'));
  });
}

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
