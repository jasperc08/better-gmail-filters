const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const appScriptRoot = path.join(__dirname, '..', 'AppsScript');
const gmailApiSource = fs.readFileSync(path.join(appScriptRoot, 'GmailApi.js'), 'utf8');

assert(!/Users\.Settings\.Filters\.delete/.test(gmailApiSource), 'GmailApi.js must not delete Gmail filters');
assert(!/Filters\.delete/.test(gmailApiSource), 'No filter deletion API should be referenced');

const calls = [];
const clean = (value) => JSON.parse(JSON.stringify(value));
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
  DriveApp: {
    createFile(blob) {
      calls.push(['drive.createFile', blob]);
      return {
        getName: () => blob.name,
        getUrl: () => 'https://drive.google.com/file/mock-export'
      };
    }
  },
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
        modify(payload, userId, messageId) {
          calls.push(['messages.modify', payload, userId, messageId]);
          return { id: messageId, labelIds: payload.addLabelIds };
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

vm.createContext(context);
for (const file of ['Constants.js', 'Helpers.js', 'GmailApi.js']) {
  vm.runInContext(fs.readFileSync(path.join(appScriptRoot, file), 'utf8'), context, { filename: file });
}

const listed = context.listAddressFilters_();
assert.deepStrictEqual(clean(listed), [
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
    archives: true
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
    archives: true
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
    archives: true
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
    archives: true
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
    archives: true
  }
]);

const created = context.createAddressFilter_('to', 'team@example.com', 'Label_1');
assert.deepStrictEqual(clean(created.criteria), { to: 'team@example.com' });
assert.deepStrictEqual(clean(created.action), {
  addLabelIds: ['Label_1'],
  removeLabelIds: ['INBOX']
});

const labels = context.listUserLabels_();
assert.deepStrictEqual(clean(labels.map((label) => label.name)), ['Clients', 'Receipts']);

const newLabel = context.createUserLabel_('Clients/Acme');
assert.strictEqual(newLabel.id, 'Label_New');
assert.strictEqual(newLabel.name, 'Clients/Acme');

const exportFile = context.exportFiltersToDrive_();
assert.strictEqual(exportFile.getName(), 'better-filters-gmail-export-manual-20260530-120000.json');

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
assert.strictEqual(imported, 1);

const modifiedCount = context.backfillAddressFilter_('from', 'sender@example.com', 'Label_1');
assert.strictEqual(modifiedCount, 2);

const merged = context.createMergedAddressFilter_('from', ['a@example.com', 'b@example.com'], 'Label_1', true);
assert.strictEqual(merged.created, true);
assert.deepStrictEqual(clean(merged.filter.criteria), { from: 'a@example.com OR b@example.com' });
assert.deepStrictEqual(clean(merged.filter.action), {
  addLabelIds: ['Label_1'],
  removeLabelIds: ['INBOX']
});
const mergedAgain = context.createMergedAddressFilter_('from', ['b@example.com', 'a@example.com'], 'Label_1', true);
assert.strictEqual(mergedAgain.created, false);
assert.strictEqual(mergedAgain.filter.id, merged.filter.id);

const mergeResult = context.mergeAllAddressFiltersSafely_();
assert(mergeResult.created >= 1);
assert(mergeResult.deleted >= 1);
assert(filterStore.some((filter) => filter.criteria.from && filter.criteria.from.includes('sender@example.com')));
assert(!filterStore.some((filter) => filter.id === 'sender-filter'));
assert(filterStore.some((filter) => filter.id === 'subject-filter'));

const addresses = context.getCurrentMessageAddresses_({
  gmail: { accessToken: 'token-1', messageId: 'msg-current' }
});
assert.deepStrictEqual(clean(addresses), {
  from: ['sender@example.com'],
  to: ['team@example.com'],
  cc: ['copy@example.com']
});

assert(!calls.some(([name]) => name.includes('.delete')), 'Sandbox should not record any delete calls');

const createCall = calls.find(([name]) => name === 'filters.create');
assert(createCall, 'Filter creation should be exercised');
assert.strictEqual(createCall[2], 'me');

const modifyCalls = calls.filter(([name]) => name === 'messages.modify');
assert.strictEqual(modifyCalls.length, 2);
assert(modifyCalls.every(([, payload]) => payload.removeLabelIds.length === 1 && payload.removeLabelIds[0] === 'INBOX'));

const removeCalls = calls.filter(([name]) => name === 'filters.remove');
assert(removeCalls.length >= 1);

console.log('gmail api sandbox tests passed');
