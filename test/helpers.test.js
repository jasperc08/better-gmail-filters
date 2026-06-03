const assert = require('assert');

global.INBOX_LABEL_ID_ = 'INBOX';

const {
  parseEmailAddresses_,
  buildSearchQuery_,
  summarizeFilter_,
  summarizeFiltersForDashboard_,
  parseAddressQuery_,
  parseCriterionAddresses_,
  groupAddressFilters_,
  buildMergedFilterQuery_,
  buildMergeableFilterEntry_,
  groupMergeableFilterEntries_,
  normalizeLabelColor_,
  normalizeFilterRequest_
} = require('../AppsScript/Helpers.js');

assert.deepStrictEqual(
  parseEmailAddresses_('Jane Example <Jane@example.com>, support@example.org, Jane Example <jane@example.com>'),
  ['jane@example.com', 'support@example.org']
);

assert.deepStrictEqual(parseEmailAddresses_(''), []);

assert.strictEqual(buildSearchQuery_('from', ' PERSON@Example.COM '), 'from:person@example.com');
assert.strictEqual(buildSearchQuery_('to', 'team@example.com'), 'to:team@example.com');

assert.deepStrictEqual(
  summarizeFilter_({
    id: 'filter-1',
    criteria: { from: 'person@example.com' },
    action: { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX'] }
  }, { Label_1: { id: 'Label_1', name: 'People', color: { backgroundColor: '#188038', textColor: '#ffffff' } } }),
  {
    id: 'filter-1',
    direction: 'from',
    address: 'person@example.com',
    labelIds: ['Label_1'],
    labelDetails: [
      {
        id: 'Label_1',
        name: 'People',
        color: { backgroundColor: '#188038', textColor: '#ffffff' }
      }
    ],
    labels: ['People'],
    archives: true
  }
);

assert.deepStrictEqual(
  normalizeLabelColor_(null),
  { backgroundColor: '#f1f3f4', textColor: '#3c4043' }
);

assert.deepStrictEqual(
  normalizeFilterRequest_({
    direction: 'to',
    address: 'ignored@example.com',
    manualAddress: 'Manual@Example.com',
    labelId: 'Label_2',
    applyExisting: 'true'
  }, {}),
  {
    direction: 'to',
    address: 'manual@example.com',
    existingLabelId: 'Label_2',
    newLabelName: '',
    applyExisting: true
  }
);

assert.deepStrictEqual(
  groupAddressFilters_([
    {
      id: 'filter-1',
      direction: 'from',
      address: 'sender1@example.com',
      labelIds: ['Label_1'],
      labelDetails: [
        {
          id: 'Label_1',
          name: 'Classics',
          color: { backgroundColor: '#fad2cf', textColor: '#a50e0e' }
        }
      ],
      labels: ['Classics'],
      archives: true
    },
    {
      id: 'filter-2',
      direction: 'to',
      address: 'team@example.com',
      labels: ['Classics'],
      archives: true
    },
    {
      id: 'filter-3',
      direction: 'from',
      address: 'sender2@example.com',
      labels: ['Classics'],
      archives: false
    }
  ]),
  [
    {
      key: 'Classics::archive',
      label: 'Classics',
      labelId: 'Label_1',
      labelColor: { backgroundColor: '#fad2cf', textColor: '#a50e0e' },
      archives: true,
      from: ['sender1@example.com'],
      to: ['team@example.com']
    },
    {
      key: 'Classics::inbox',
      label: 'Classics',
      labelId: '',
      labelColor: { backgroundColor: '#f1f3f4', textColor: '#3c4043' },
      archives: false,
      from: ['sender2@example.com'],
      to: []
    }
  ]
);

assert.strictEqual(
  buildMergedFilterQuery_('from', ['A@Example.com', 'b@example.com', 'a@example.com']),
  'a@example.com OR b@example.com'
);

assert.deepStrictEqual(
  parseAddressQuery_('from:a@example.com OR from:b@example.com'),
  [
    { direction: 'from', address: 'a@example.com' },
    { direction: 'from', address: 'b@example.com' }
  ]
);

assert.deepStrictEqual(
  parseCriterionAddresses_('a@example.com OR b@example.com', 'from'),
  [
    { direction: 'from', address: 'a@example.com' },
    { direction: 'from', address: 'b@example.com' }
  ]
);

assert.deepStrictEqual(
  summarizeFiltersForDashboard_({
    id: 'merged-1',
    criteria: { query: '{to:team@example.com to:ops@example.com}' },
    action: { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX'] }
  }, { Label_1: 'Teams' }),
  [
    {
      id: 'merged-1',
      direction: 'to',
      address: 'team@example.com',
      labelIds: ['Label_1'],
      labelDetails: [
        {
          id: 'Label_1',
          name: 'Teams',
          color: { backgroundColor: '#f1f3f4', textColor: '#3c4043' }
        }
      ],
      labels: ['Teams'],
      archives: true
    },
    {
      id: 'merged-1',
      direction: 'to',
      address: 'ops@example.com',
      labelIds: ['Label_1'],
      labelDetails: [
        {
          id: 'Label_1',
          name: 'Teams',
          color: { backgroundColor: '#f1f3f4', textColor: '#3c4043' }
        }
      ],
      labels: ['Teams'],
      archives: true
    }
  ]
);

assert.deepStrictEqual(
  buildMergeableFilterEntry_({
    id: 'old-1',
    criteria: { from: 'a@example.com OR b@example.com' },
    action: { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX'] }
  }),
  {
    id: 'old-1',
    direction: 'from',
    labelId: 'Label_1',
    archives: true,
    addresses: ['a@example.com', 'b@example.com']
  }
);

assert.deepStrictEqual(
  groupMergeableFilterEntries_([
    {
      id: 'old-1',
      direction: 'from',
      labelId: 'Label_1',
      archives: true,
      addresses: ['a@example.com']
    },
    {
      id: 'old-2',
      direction: 'from',
      labelId: 'Label_1',
      archives: true,
      addresses: ['b@example.com']
    }
  ]),
  [
    {
      key: 'Label_1::from::archive',
      labelId: 'Label_1',
      direction: 'from',
      archives: true,
      addresses: ['a@example.com', 'b@example.com'],
      filterIds: ['old-1', 'old-2']
    }
  ]
);

console.log('helper tests passed');
