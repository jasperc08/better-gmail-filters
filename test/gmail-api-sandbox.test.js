const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { testCase, printSummary } = require('./test-harness');

const appScriptRoot = path.join(__dirname, '..', 'AppsScript');
const appScriptFiles = ['Constants.gs', 'Helpers.gs', 'GmailApi.gs', 'Code.gs'];

function readAppScriptFile(fileName) {
  return fs.readFileSync(path.join(appScriptRoot, fileName), 'utf8');
}

function loadAppScriptFiles(targetContext) {
  vm.createContext(targetContext);
  appScriptFiles.forEach((fileName) => {
    vm.runInContext(readAppScriptFile(fileName), targetContext, { filename: fileName });
  });
}

const gmailApiSource = readAppScriptFile('GmailApi.gs');
const codeSource = readAppScriptFile('Code.gs');

testCase('source code does not reference the unsupported Gmail filter delete API', () => {
  assert(!/Users\.Settings\.Filters\.delete/.test(gmailApiSource), 'GmailApi.gs must not delete Gmail filters');
  assert(!/Filters\.delete/.test(gmailApiSource), 'No filter deletion API should be referenced');
});

testCase('authorization guard does not wrap card rendering in the auth catch', () => {
  assert(
    /ScriptApp\.requireScopes[\s\S]+?catch \(err\)[\s\S]+?return buildAuthorizationCard_\(err\);[\s\S]+?try \{[\s\S]+?return buildDashboardCard_/.test(codeSource),
    'withAuthorization_ should catch authorization failures separately from card rendering failures'
  );
});

const calls = [];
const clean = (value) => JSON.parse(JSON.stringify(value));
const callsNamed = (name) => calls.filter(([callName]) => callName === name);
const hasCallNamed = (name) => calls.some(([callName]) => callName === name);
let nextFilterId = 1;
let filterStore = [
  {
    id: 'sender-filter',
    criteria: { from: 'sender@example.com' },
    action: { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX'] }
  },
  {
    id: 'subject-filter',
    criteria: { subject: 'receipt' },
    action: { addLabelIds: ['Label_2'] }
  },
  {
    id: 'multi-from-filter',
    criteria: { from: 'or1@example.com OR or2@example.com' },
    action: { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX'] }
  },
  {
    id: 'specifier-filter',
    criteria: { from: 'JPMorgan Chase OR @otp.workday.com OR @myworkday.com' },
    action: { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX', 'SPAM'] }
  },
  {
    id: 'merged-filter',
    criteria: { query: '{from:merged1@example.com from:merged2@example.com}' },
    action: { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX'] }
  }
];

const context = {
  console,
  Session: {
    getScriptTimeZone() {
      return 'Etc/UTC';
    }
  },
  Utilities: {
    formatDate() {
      return '20260530-120000';
    },
    newBlob(contents, contentType, name) {
      return { contents, contentType, name };
    }
  },
  Drive: {
    Files: {
      create(resource, blob, options) {
        calls.push(['drive.files.create', resource, blob, options]);
        return {
          id: 'mock-export',
          name: resource.name,
          webViewLink: 'https://drive.google.com/file/mock-export'
        };
      }
    }
  },
  LockService: {
    getUserLock() {
      return {
        waitLock() {},
        releaseLock() {}
      };
    }
  },
  CacheService: {
    getUserCache() {
      return {
        put(key, value) {
          calls.push(['cache.put', key, value]);
          context.__cache[key] = value;
        },
        get(key) {
          return context.__cache[key] || null;
        },
        remove(key) {
          delete context.__cache[key];
        }
      };
    }
  },
  __cache: {},
  Gmail: {
    Users: {
      Settings: {
        Filters: {
          list(userId) {
            calls.push(['filters.list', userId]);
            return {
              filter: clean(filterStore)
            };
          },
          create(payload, userId) {
            calls.push(['filters.create', payload, userId]);
            const created = { id: `created-filter-${nextFilterId++}`, ...clean(payload) };
            filterStore.push(created);
            return created;
          },
          remove(userId, filterId) {
            calls.push(['filters.remove', userId, filterId]);
            filterStore = filterStore.filter((filter) => filter.id !== filterId);
            return {};
          },
          delete() {
            throw new Error('Filters.delete must never be called');
          }
        }
      },
      Labels: {
        list(userId) {
          calls.push(['labels.list', userId]);
          return {
            labels: [
              { id: 'INBOX', name: 'Inbox', type: 'system' },
              { id: 'Label_1', name: 'Clients', type: 'user', color: { backgroundColor: '#d7aefb', textColor: '#3c1f5b' } },
              { id: 'Label_2', name: 'Receipts', type: 'user' }
            ]
          };
        },
        get(userId, labelId) {
          calls.push(['labels.get', userId, labelId]);
          return { id: labelId, name: 'Clients', type: 'user' };
        },
        create(payload, userId) {
          calls.push(['labels.create', payload, userId]);
          return { id: 'Label_New', type: 'user', ...payload };
        },
        delete() {
          throw new Error('Labels.delete must never be called');
        }
      },
      Messages: {
        list(userId, options) {
          calls.push(['messages.list', userId, options]);
          return {
            messages: [{ id: 'msg-1' }, { id: 'msg-2' }]
          };
        },
        batchModify(payload, userId) {
          calls.push(['messages.batchModify', payload, userId]);
        },
        delete() {
          throw new Error('Messages.delete must never be called');
        }
      }
    }
  },
  GmailApp: {
    setCurrentMessageAccessToken(token) {
      calls.push(['gmailApp.setCurrentMessageAccessToken', token]);
    },
    getMessageById(messageId) {
      calls.push(['gmailApp.getMessageById', messageId]);
      return {
        getFrom: () => 'Sender <sender@example.com>',
        getTo: () => 'Team <team@example.com>',
        getCc: () => 'Copy <copy@example.com>'
      };
    }
  }
};

loadAppScriptFiles(context);

const sortSummaries = (summaries) => summaries.sort((left, right) =>
  `${left.id}:${left.address}`.localeCompare(`${right.id}:${right.address}`)
);
const listed = sortSummaries(clean(context.listAddressFilters_()));
const dashboardGroups = context.groupAddressFilters_(listed);
testCase('dashboard listing expands email, query, name, and domain-fragment filter matches', () => {
  assert.deepStrictEqual(listed, sortSummaries([
  {
    id: 'sender-filter',
    direction: 'from',
    address: 'sender@example.com',
    labelIds: ['Label_1'],
    labelDetails: [
      {
        id: 'Label_1',
        name: 'Clients',
        color: { backgroundColor: '#d7aefb', textColor: '#3c1f5b' }
      }
    ],
    labels: ['Clients'],
    archives: true,
    neverSpam: false
  },
  {
    id: 'multi-from-filter',
    direction: 'from',
    address: 'or1@example.com',
    labelIds: ['Label_1'],
    labelDetails: [
      {
        id: 'Label_1',
        name: 'Clients',
        color: { backgroundColor: '#d7aefb', textColor: '#3c1f5b' }
      }
    ],
    labels: ['Clients'],
    archives: true,
    neverSpam: false
  },
  {
    id: 'multi-from-filter',
    direction: 'from',
    address: 'or2@example.com',
    labelIds: ['Label_1'],
    labelDetails: [
      {
        id: 'Label_1',
        name: 'Clients',
        color: { backgroundColor: '#d7aefb', textColor: '#3c1f5b' }
      }
    ],
    labels: ['Clients'],
    archives: true,
    neverSpam: false
  },
  {
    id: 'merged-filter',
    direction: 'from',
    address: 'merged1@example.com',
    labelIds: ['Label_1'],
    labelDetails: [
      {
        id: 'Label_1',
        name: 'Clients',
        color: { backgroundColor: '#d7aefb', textColor: '#3c1f5b' }
      }
    ],
    labels: ['Clients'],
    archives: true,
    neverSpam: false
  },
  {
    id: 'merged-filter',
    direction: 'from',
    address: 'merged2@example.com',
    labelIds: ['Label_1'],
    labelDetails: [
      {
        id: 'Label_1',
        name: 'Clients',
        color: { backgroundColor: '#d7aefb', textColor: '#3c1f5b' }
      }
    ],
    labels: ['Clients'],
    archives: true,
    neverSpam: false
  },
  {
    id: 'specifier-filter',
    direction: 'from',
    address: 'JPMorgan Chase',
    labelIds: ['Label_1'],
    labelDetails: [
      {
        id: 'Label_1',
        name: 'Clients',
        color: { backgroundColor: '#d7aefb', textColor: '#3c1f5b' }
      }
    ],
    labels: ['Clients'],
    archives: true,
    neverSpam: true
  },
  {
    id: 'specifier-filter',
    direction: 'from',
    address: '@otp.workday.com',
    labelIds: ['Label_1'],
    labelDetails: [
      {
        id: 'Label_1',
        name: 'Clients',
        color: { backgroundColor: '#d7aefb', textColor: '#3c1f5b' }
      }
    ],
    labels: ['Clients'],
    archives: true,
    neverSpam: true
  },
  {
    id: 'specifier-filter',
    direction: 'from',
    address: '@myworkday.com',
    labelIds: ['Label_1'],
    labelDetails: [
      {
        id: 'Label_1',
        name: 'Clients',
        color: { backgroundColor: '#d7aefb', textColor: '#3c1f5b' }
      }
    ],
    labels: ['Clients'],
    archives: true,
    neverSpam: true
  }
  ]));
});

testCase('dashboard merge eligibility only allows exact safe-merge groups', () => {
  const normalSenderGroup = dashboardGroups.find((group) =>
    group.labelId === 'Label_1' &&
    group.archives &&
    !group.neverSpam &&
    group.from.includes('sender@example.com')
  );
  assert.strictEqual(context.getDashboardMergeEligibility_(normalSenderGroup).from, true);
  assert.strictEqual(
    context.getDashboardMergeEligibility_({
      ...normalSenderGroup,
      from: normalSenderGroup.from.concat('complex@example.com')
    }).from,
    false
  );
});

const created = context.createAddressFilter_('to', 'team@example.com', 'Label_1', false);
testCase('recipient filter creation applies the selected label and skips Inbox without changing Spam behavior', () => {
  assert.deepStrictEqual(clean(created.criteria), { to: 'team@example.com' });
  assert.deepStrictEqual(clean(created.action), {
    addLabelIds: ['Label_1'],
    removeLabelIds: ['INBOX']
  });
});

const createdNeverSpam = context.createAddressFilter_('from', 'trusted@example.com', 'Label_1', true);
testCase('filter creation adds Never send it to Spam only when requested', () => {
  assert.deepStrictEqual(clean(createdNeverSpam.action), {
    addLabelIds: ['Label_1'],
    removeLabelIds: ['INBOX', 'SPAM']
  });
});

const labels = context.listUserLabels_();
testCase('user label listing excludes system labels and sorts by name', () => {
  assert.deepStrictEqual(clean(labels.map((label) => label.name)), ['Clients', 'Receipts']);
});

const newLabel = context.createUserLabel_('Clients/Acme');
testCase('new label creation preserves the requested nested label name', () => {
  assert.strictEqual(newLabel.id, 'Label_New');
  assert.strictEqual(newLabel.name, 'Clients/Acme');
});

const exportFile = context.exportFiltersToDrive_();
testCase('manual export creates a timestamped JSON file in Drive', () => {
  assert.strictEqual(exportFile.name, 'better-filters-gmail-export-manual-20260530-120000.json');
  assert.strictEqual(exportFile.url, 'https://drive.google.com/file/mock-export');
  const payload = JSON.parse(callsNamed('drive.files.create')[0][2].contents);
  assert.strictEqual(payload.version, 1);
  assert.strictEqual(payload.reason, 'manual');
  assert.strictEqual(payload.filters.length, filterStore.length);
});

const imported = context.importFiltersFromJson_(JSON.stringify({
  version: 1,
  filters: [
    {
      criteria: { from: 'imported@example.com' },
      action: { addLabelIds: ['Label_Old'], removeLabelIds: ['INBOX'] },
      labelNames: ['Imported Label']
    }
  ]
}));
testCase('JSON import creates filters and missing labels without deleting existing filters', () => {
  assert.strictEqual(imported, 1);
  assert(hasCallNamed('labels.create'));
  assert(!hasCallNamed('filters.remove'));
  const importedFilter = filterStore.find((filter) => filter.criteria.from === 'imported@example.com');
  assert(!importedFilter.action.removeLabelIds.includes('SPAM'));
});

const modifiedCount = context.backfillAddressFilter_('from', 'sender@example.com', 'Label_1');
testCase('import creates labels whose names match prototype properties', () => {
  ['constructor', '__proto__'].forEach(name => {
    const before = callsNamed('labels.create').length;
    context.importFiltersFromJson_(JSON.stringify({ version: 1, filters: [{
      criteria: { from: 'prototype-label@example.com' },
      action: { addLabelIds: ['Label_Old'] }, labelNames: [name]
    }] }));
    assert.strictEqual(callsNamed('labels.create').length, before + 1);
    assert.strictEqual(callsNamed('labels.create').at(-1)[1].name, name);
    assert.strictEqual(filterStore.at(-1).action.addLabelIds[0], 'Label_New');
  });
});

testCase('export retains a usable link when Drive omits webViewLink', () => {
  const create = context.Drive.Files.create;
  try {
    context.Drive.Files.create = resource => ({ id: 'export-id', name: resource.name });
    assert.strictEqual(context.exportFiltersToDrive_().url, 'https://drive.google.com/open?id=export-id');
  } finally {
    context.Drive.Files.create = create;
  }
});

testCase('merging an already consolidated mailbox makes no writes or undo changes', () => {
  const previous = filterStore;
  const snapshot = JSON.stringify(context.__cache);
  const writes = calls.filter(([name]) => ['filters.create', 'filters.remove', 'cache.put'].includes(name)).length;
  try {
    filterStore = [{ id: 'only', criteria: { from: 'a@example.com OR b@example.com' }, action: { addLabelIds: ['Label_1'] } }];
    const result = context.mergeAllAddressFiltersSafely_();
    assert.strictEqual(result.created, 0);
    assert.strictEqual(result.deleted, 0);
    assert.strictEqual(JSON.stringify(context.__cache), snapshot);
    assert.strictEqual(calls.filter(([name]) => ['filters.create', 'filters.remove', 'cache.put'].includes(name)).length, writes);
  } finally {
    filterStore = previous;
  }
});

testCase('backfill labels and archives each existing matching message', () => {
  assert.strictEqual(modifiedCount, 2);
  assert.deepStrictEqual(clean(callsNamed('messages.batchModify')), [
    ['messages.batchModify', { ids: ['msg-1', 'msg-2'], addLabelIds: ['Label_1'], removeLabelIds: ['INBOX'] }, 'me']
  ]);
});

testCase('filter creation message reports backfill failure without hiding created filter success', () => {
  assert.strictEqual(
    context.buildCreateFilterSuccessMessage_('sender@example.com', 0, 'Gmail timed out'),
    'Filter created for sender@example.com. Could not confirm the update to existing mail. Gmail timed out'
  );
});


filterStore.push(
  {
    id: 'group-source-1',
    criteria: { to: 'first@example.com' },
    action: { addLabelIds: ['Label_2'] }
  },
  {
    id: 'group-source-2',
    criteria: { to: 'second@example.com' },
    action: { addLabelIds: ['Label_2'] }
  }
);
const groupMergeResult = context.mergeAddressFilterGroupSafely_(
  'to',
  'Label_2',
  false,
  false,
  ['first@example.com', 'second@example.com']
);
testCase('per-label merge creates a verified replacement and removes its source filters', () => {
  assert.strictEqual(groupMergeResult.created, 1);
  assert.strictEqual(groupMergeResult.deleted, 2);
  assert(!filterStore.some((filter) => filter.id === 'group-source-1'));
  assert(!filterStore.some((filter) => filter.id === 'group-source-2'));
  assert(filterStore.some((filter) =>
    filter.criteria.to === 'first@example.com OR second@example.com' &&
    filter.action.addLabelIds[0] === 'Label_2'
  ));
});

filterStore.push(
  {
    id: 'existing-consolidated-filter',
    criteria: { to: 'alpha@example.com OR beta@example.com' },
    action: { addLabelIds: ['Label_3'], removeLabelIds: ['SPAM'] }
  },
  {
    id: 'redundant-source-filter',
    criteria: { to: 'alpha@example.com' },
    action: { addLabelIds: ['Label_3'], removeLabelIds: ['SPAM'] }
  }
);
const existingKeeperMergeResult = context.mergeAddressFilterGroupSafely_(
  'to',
  'Label_3',
  false,
  true,
  ['alpha@example.com', 'beta@example.com']
);
testCase('per-label merge reuses an equivalent existing filter instead of creating a duplicate', () => {
  assert.strictEqual(existingKeeperMergeResult.created, 0);
  assert.strictEqual(existingKeeperMergeResult.deleted, 1);
  assert(filterStore.some((filter) => filter.id === 'existing-consolidated-filter'));
  assert(!filterStore.some((filter) => filter.id === 'redundant-source-filter'));
});

const mergeResult = context.mergeAllAddressFiltersSafely_();
testCase('safe merge removes covered sources while preserving incompatible and complex filters', () => {
  assert(mergeResult.created >= 1);
  assert(mergeResult.deleted >= 1);
  assert(filterStore.some((filter) => filter.criteria.from && filter.criteria.from.includes('sender@example.com')));
  assert(filterStore.some((filter) => filter.criteria.from && filter.criteria.from.includes('JPMorgan Chase')));
  assert(!filterStore.some((filter) => filter.id === 'sender-filter'));
  assert(filterStore.some((filter) => filter.id === 'subject-filter'));
});

testCase('safe merge keeps filters with different Spam behavior in separate groups', () => {
  const normalSpam = filterStore.find((filter) =>
    filter.action &&
    filter.action.addLabelIds &&
    filter.action.addLabelIds.includes('Label_1') &&
    filter.criteria.from &&
    filter.criteria.from.includes('sender@example.com')
  );
  const neverSpam = filterStore.find((filter) =>
    filter.action &&
    filter.action.addLabelIds &&
    filter.action.addLabelIds.includes('Label_1') &&
    filter.criteria.from &&
    filter.criteria.from.includes('JPMorgan Chase')
  );
  assert(normalSpam, 'A normal Spam-behavior Label_1 sender filter should exist');
  assert(neverSpam, 'A Never Spam Label_1 sender filter should exist');
  assert(!normalSpam.action.removeLabelIds.includes('SPAM'));
  assert(neverSpam.action.removeLabelIds.includes('SPAM'));
});

const undoResult = context.undoLastMerge_();
testCase('temporary undo restores source filters and removes newly created merged filters', () => {
  assert(undoResult.message.includes('Restored'));
  assert(filterStore.some((filter) => filter.criteria.from === 'sender@example.com'));
  assert(filterStore.some((filter) => filter.criteria.from === 'JPMorgan Chase OR @otp.workday.com OR @myworkday.com'));
});

const addresses = context.getCurrentMessageAddresses_({
  gmail: { accessToken: 'token-1', messageId: 'msg-current' }
});
testCase('current message extraction reads From, To, and Cc addresses using the event access token', () => {
  assert.deepStrictEqual(clean(addresses), {
    from: ['sender@example.com'],
    to: ['team@example.com'],
    cc: ['copy@example.com']
  });
  assert(hasCallNamed('gmailApp.setCurrentMessageAccessToken'));
});

testCase('sandbox records no message, label, or unsupported filter delete calls', () => {
  assert(!calls.some(([name]) => name.includes('.delete')), 'Sandbox should not record any delete calls');
});

testCase('Gmail API calls target the authenticated user and use filter remove during verified merges', () => {
  const createCall = callsNamed('filters.create')[0];
  assert(createCall, 'Filter creation should be exercised');
  assert.strictEqual(createCall[2], 'me');
  const removeCalls = callsNamed('filters.remove');
  assert(removeCalls.length >= 1);
});

const api = context.Gmail.Users.Settings.Filters;
function simulate(name, filters, test) {
  testCase(name, () => {
    const previous = filterStore;
    const original = { ...api };
    const messages = { ...context.Gmail.Users.Messages };
    const cache = context.__cache;
    const lock = context.LockService.getUserLock;
    context.__cache = {};
    filterStore = clean(filters);
    try { test(); } finally {
      filterStore = previous;
      Object.assign(api, original);
      Object.assign(context.Gmail.Users.Messages, messages);
      context.__cache = cache;
      context.LockService.getUserLock = lock;
    }
  });
}
const sources = ['a','b','c','d'].map((id, i) => ({
  id, criteria: { from: id + '@example.com' },
  action: { addLabelIds: [i < 2 ? 'Label_1' : 'Label_2'] }
}));

simulate('empty backfill does not write and pagination batches 100 unique IDs once', [], () => {
  const messages = context.Gmail.Users.Messages;
  const count = callsNamed('messages.batchModify').length;
  messages.list = () => ({});
  assert.strictEqual(context.backfillAddressFilter_('to', 'a@example.com', 'Label_1'), 0);
  assert.strictEqual(callsNamed('messages.batchModify').length, count);
  let pages = 0;
  messages.list = (_, options) => {
    assert.strictEqual(options.q, 'to:a@example.com');
    assert.strictEqual(options.maxResults, [100, 40, 1][pages]);
    const start = [0, 59, 99][pages++];
    return { messages: Array.from({ length: Math.min(60, options.maxResults) }, (_, i) => ({ id: String(start+i) })), nextPageToken: 'more' };
  };
  assert.strictEqual(context.backfillAddressFilter_('to', 'a@example.com', 'Label_1'), 100);
  assert.strictEqual(callsNamed('messages.batchModify').length, count + 1);
  assert.strictEqual(new Set(callsNamed('messages.batchModify').at(-1)[1].ids).size, 100);
});

simulate('failed second replacement rolls back the first without touching sources', sources, () => {
  const create = api.create;
  api.create = (body, user) => {
    if (body.action.addLabelIds[0] === 'Label_2') throw Error('quota');
    return create(body, user);
  };
  assert.throws(() => context.mergeAllAddressFiltersSafely_(), /quota/);
  assert.deepStrictEqual(filterStore, sources);
});

simulate('timeout after removal restores the missing original before cleanup', sources, () => {
  const remove = api.remove;
  api.remove = (user, id) => {
    remove(user, id);
    if (id === 'a') throw Error('timeout');
  };
  assert.throws(() => context.mergeAllAddressFiltersSafely_(), /restored/);
  assert.deepStrictEqual(filterStore.map(context.filterKey_).sort(), sources.map(context.filterKey_).sort());
});

simulate('interrupted undo can resume without duplicate originals or premature deletion', sources, () => {
  context.mergeAllAddressFiltersSafely_();
  const create = api.create;
  api.create = (body, user) => {
    const result = create(body, user);
    if (body.criteria.from === 'b@example.com') throw Error('timeout');
    return result;
  };
  assert.throws(() => context.undoLastMerge_(), /timeout/);
  assert.strictEqual(filterStore.filter(f => f.criteria.from.includes(' OR ')).length, 2);
  api.create = create;
  context.undoLastMerge_();
  assert.deepStrictEqual(filterStore.map(context.filterKey_).sort(), sources.map(context.filterKey_).sort());
  assert.match(context.undoLastMerge_().message, /No temporary/);
});

simulate('busy user lock prevents merge and undo from reading stale state', sources, () => {
  const before = calls.length;
  context.LockService.getUserLock = () => ({ waitLock() { throw Error('busy'); } });
  assert.throws(() => context.mergeAllAddressFiltersSafely_(), /busy/);
  assert.throws(() => context.undoLastMerge_(), /busy/);
  assert.strictEqual(calls.length, before);
});

const incoming = sources.slice(0,2).map(f => ({ ...f, labelNames: ['Clients'] }));
simulate('unsupported versions and malformed later entries abort before any writes', [], () => {
  const before = calls.length;
  for (const payload of [{ version: 2, filters: incoming }, { version: 1, filters: [...incoming, {}] }]) {
    assert.throws(() => context.importFiltersFromJson_(JSON.stringify(payload)));
  }
  assert.strictEqual(calls.length, before);
});

simulate('retry after partial import skips matching rules', [], () => {
  const json = JSON.stringify({ version: 1, filters: incoming });
  const create = api.create;
  api.create = (body, user) => {
    if (filterStore.length) throw Error('quota');
    return create(body, user);
  };
  assert.throws(() => context.importFiltersFromJson_(json), /filter 2.*Confirmed 1/);
  api.create = create;
  assert.strictEqual(context.importFiltersFromJson_(json), 1);
  assert.strictEqual(context.importFiltersFromJson_(json), 0);
  assert.strictEqual(filterStore.length, 2);
});

simulate('undo keeps the snapshot if Gmail silently retains a replacement', sources, () => {
  context.mergeAllAddressFiltersSafely_();
  const remove = api.remove;
  api.remove = () => {};
  assert.throws(() => context.undoLastMerge_(), /Retry undo/);
  assert(context.__cache[context.MERGE_SNAPSHOT_CACHE_KEY_]);
  api.remove = remove;
  context.undoLastMerge_();
  assert.deepStrictEqual(filterStore.map(context.filterKey_).sort(), sources.map(context.filterKey_).sort());
  assert(!context.__cache[context.MERGE_SNAPSHOT_CACHE_KEY_]);
});

simulate('ambiguous direct address expressions stay untouched during bulk merge', [
  ...sources.slice(0,2),
  ...['{a@example.com b@example.com}', 'a@example.com or b@example.com',
    'sender@example.com -subject:invoice', 'Alice AND Bob'].map((from, i) => ({
    id: 'complex-' + i, criteria: { from }, action: { addLabelIds: ['Label_1'] }
  }))
], () => {
  const before = filterStore.slice(2);
  assert.strictEqual(context.mergeAllAddressFiltersSafely_().deleted, 2);
  assert.deepStrictEqual(filterStore.filter(f => f.id.startsWith('complex-')), before);
});

simulate('failed replacement verification leaves all originals intact', sources, () => {
  const create = api.create;
  api.create = (body, user) => create({ ...body, action: { addLabelIds: ['Label_wrong'] } }, user);
  assert.throws(() => context.mergeAllAddressFiltersSafely_(), /does not cover/);
  assert.deepStrictEqual(filterStore, sources);
});

simulate('failed rollback retains replacement coverage when a source cannot be restored', sources, () => {
  const remove = api.remove, create = api.create;
  api.remove = (user, id) => {
    if (id === 'b') throw Error('timeout');
    remove(user, id);
  };
  api.create = (body, user) => {
    if (body.criteria.from === 'a@example.com') throw Error('quota');
    return create(body, user);
  };
  assert.throws(() => context.mergeAllAddressFiltersSafely_(), /Recovery incomplete/);
  assert(filterStore.some(f => f.criteria.from === 'a@example.com OR b@example.com'));
  assert(filterStore.some(f => f.id === 'b'));
});

printSummary('gmail api sandbox suite');
