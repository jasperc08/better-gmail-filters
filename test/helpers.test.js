const assert = require('assert');
const { testCase, printSummary } = require('./test-harness');

global.INBOX_LABEL_ID_ = 'INBOX';
global.SPAM_LABEL_ID_ = 'SPAM';

// Apps Script files are plain JavaScript locally; .gs keeps the deployed source familiar.
require.extensions['.gs'] = require.extensions['.js'];

const {
  parseEmailAddresses_,
  buildSearchQuery_,
  summarizeFilter_,
  summarizeFiltersForDashboard_,
  parseAddressQuery_,
  parsePureDirectionalQuery_,
  parseCriterionSpecifiers_,
  parseSpecifierList_,
  groupAddressFilters_,
  buildMergedFilterQuery_,
  buildMergeableFilterEntry_,
  groupMergeableFilterEntries_,
  normalizeLabelColor_,
  normalizeFilterRequest_
} = require('../AppsScript/Helpers.gs');

testCase('email parser extracts, normalizes, and deduplicates mailbox addresses', () => {
  assert.deepStrictEqual(
    parseEmailAddresses_('Jane Example <Jane@example.com>, support@example.org, Jane Example <jane@example.com>'),
    ['jane@example.com', 'support@example.org']
  );
  assert.deepStrictEqual(parseEmailAddresses_(''), []);
});

testCase('search query builder creates normalized sender and recipient Gmail queries', () => {
  assert.strictEqual(buildSearchQuery_('from', ' PERSON@Example.COM '), 'from:person@example.com');
  assert.strictEqual(buildSearchQuery_('to', 'team@example.com'), 'to:team@example.com');
});

testCase('filter summary carries label identity, color, Inbox archive, and Spam behavior', () => {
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
      archives: true,
      neverSpam: false
    }
  );
});

testCase('label color normalization provides a neutral Gmail-style fallback', () => {
  assert.deepStrictEqual(
    normalizeLabelColor_(null),
    { backgroundColor: '#f1f3f4', textColor: '#3c4043' }
  );
});

testCase('filter form normalization prefers manual input and preserves backfill choice', () => {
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
      archives: true,
      applyExisting: true,
      neverSpam: false
    }
  );
});

testCase('dashboard grouping separates archive behavior and preserves label colors', () => {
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
        id: 'filter-3',
        direction: 'from',
        address: 'sender2@example.com',
        labelIds: ['Label_1'],
        labelDetails: [
          {
            id: 'Label_1',
            name: 'Classics',
            color: { backgroundColor: '#fad2cf', textColor: '#a50e0e' }
          }
        ],
        labels: ['Classics'],
        archives: false
      }
    ]),
    [
      {
        key: 'Label_1::archive::normal-spam',
        label: 'Classics',
        labelId: 'Label_1',
        labelColor: { backgroundColor: '#fad2cf', textColor: '#a50e0e' },
        archives: true,
        neverSpam: false,
        from: ['sender1@example.com'],
        to: ['team@example.com']
      },
      {
        key: 'Label_1::inbox::normal-spam',
        label: 'Classics',
        labelId: 'Label_1',
        labelColor: { backgroundColor: '#fad2cf', textColor: '#a50e0e' },
        archives: false,
        neverSpam: false,
        from: ['sender2@example.com'],
        to: []
      }
    ]
  );
});

testCase('dashboard grouping keeps the correct label ID for multi-label filters', () => {
  assert.deepStrictEqual(
    groupAddressFilters_([
      {
        id: 'filter-multi-label',
        direction: 'from',
        address: 'sender@example.com',
        labelIds: ['Label_1', 'Label_2'],
        labelDetails: [
          { id: 'Label_1', name: 'Clients', color: { backgroundColor: '#f1f3f4', textColor: '#3c4043' } },
          { id: 'Label_2', name: 'Priority', color: { backgroundColor: '#fce8e6', textColor: '#c5221f' } }
        ],
        labels: ['Clients', 'Priority'],
        archives: true,
        neverSpam: false
      }
    ]).map((group) => ({ key: group.key, labelId: group.labelId, label: group.label })),
    [
      { key: 'Label_1::archive::normal-spam', labelId: 'Label_1', label: 'Clients' },
      { key: 'Label_2::archive::normal-spam', labelId: 'Label_2', label: 'Priority' }
    ]
  );
});

testCase('merged filter builder deduplicates specifiers case-insensitively while preserving display text', () => {
  assert.strictEqual(
    buildMergedFilterQuery_(['A@Example.com', 'b@example.com', 'a@example.com']),
    'A@Example.com OR b@example.com'
  );
});

testCase('specifier parser extracts names, domain fragments, and email addresses from wrapped criteria', () => {
  assert.deepStrictEqual(
    parseSpecifierList_('from:(JPMorgan Chase OR @otp.workday.com OR @myworkday.com OR jobs@google.com)', 'from'),
    ['JPMorgan Chase', '@otp.workday.com', '@myworkday.com', 'jobs@google.com']
  );
});

testCase('criterion parser returns directional matches for non-email sender specifiers', () => {
  assert.deepStrictEqual(
    parseCriterionSpecifiers_('JPMorgan Chase OR @otp.workday.com OR @myworkday.com', 'from'),
    [
      { direction: 'from', address: 'JPMorgan Chase' },
      { direction: 'from', address: '@otp.workday.com' },
      { direction: 'from', address: '@myworkday.com' }
    ]
  );
});

testCase('query parser extracts repeated directional email operators', () => {
  assert.deepStrictEqual(
    parseAddressQuery_('from:a@example.com OR from:b@example.com'),
    [
      { direction: 'from', address: 'a@example.com' },
      { direction: 'from', address: 'b@example.com' }
    ]
  );
});

testCase('pure directional query parser extracts wrapped sender specifiers', () => {
  assert.deepStrictEqual(
    parsePureDirectionalQuery_('from:(JPMorgan Chase OR @otp.workday.com OR jobs@google.com)'),
    [
      { direction: 'from', address: 'JPMorgan Chase' },
      { direction: 'from', address: '@otp.workday.com' },
      { direction: 'from', address: 'jobs@google.com' }
    ]
  );
});

testCase('dashboard summary expands legacy query filters into individual matches', () => {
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
        archives: true,
        neverSpam: false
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
        archives: true,
        neverSpam: false
      }
    ]
  );
});

testCase('mergeable filter entry accepts simple OR email criteria', () => {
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
      neverSpam: false,
      addresses: ['a@example.com', 'b@example.com']
    }
  );
});

testCase('mergeable filter entry accepts names and domain fragments as sender specifiers', () => {
  assert.deepStrictEqual(
    buildMergeableFilterEntry_({
      id: 'old-specifiers',
      criteria: { from: 'JPMorgan Chase OR @otp.workday.com OR @myworkday.com' },
      action: { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX'] }
    }),
    {
      id: 'old-specifiers',
      direction: 'from',
      labelId: 'Label_1',
      archives: true,
      neverSpam: false,
      addresses: ['JPMorgan Chase', '@otp.workday.com', '@myworkday.com']
    }
  );
});

testCase('merge grouping combines compatible source filters and records their source IDs', () => {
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
        key: 'Label_1::from::archive::normal-spam',
        labelId: 'Label_1',
        direction: 'from',
        archives: true,
        neverSpam: false,
        addresses: ['a@example.com', 'b@example.com'],
        filterIds: ['old-1', 'old-2']
      }
    ]
  );
});

testCase('mergeable filter entry accepts the Gmail Never send it to Spam action', () => {
  assert.deepStrictEqual(
    buildMergeableFilterEntry_({
      id: 'never-spam-source',
      criteria: { from: 'jobs@example.com' },
      action: { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX', 'SPAM'] }
    }),
    {
      id: 'never-spam-source',
      direction: 'from',
      labelId: 'Label_1',
      archives: true,
      neverSpam: true,
      addresses: ['jobs@example.com']
    }
  );
});

testCase('merge parsing rejects implicit AND and extra search operators but preserves explicit OR', () => {
  ['from:a@example.com from:b@example.com', '(from:a@example.com from:b@example.com)',
    'from:a@example.com OR from:b@example.com subject:invoice',
    'from:(a@example.com AND b@example.com)'].forEach(query => {
    assert.deepStrictEqual(parsePureDirectionalQuery_(query), []);
    assert.strictEqual(buildMergeableFilterEntry_({
      criteria: { query }, action: { addLabelIds: ['Label_1'] }
    }), null);
  });
  ['{from:a@example.com from:b@example.com}', 'from:a@example.com OR from:b@example.com'].forEach(query => {
    assert.strictEqual(parsePureDirectionalQuery_(query).length, 2);
  });
});

testCase('dashboard expansion preserves the source filter and its additional criteria', () => {
  const filter = {
    id: 'complex', criteria: { from: 'a@example.com OR b@example.com', subject: 'invoice' },
    action: { addLabelIds: ['Label_1'], removeLabelIds: ['INBOX'] }
  };
  const before = JSON.stringify(filter);
  const summaries = summarizeFiltersForDashboard_(filter, { Label_1: 'Invoices' });
  assert.strictEqual(summaries.length, 2);
  assert.strictEqual(JSON.stringify(filter), before);
  assert(summaries.every(summary => summary.archives && summary.labels[0] === 'Invoices'));
});

testCase('specifier deduplication preserves names that match Object prototype properties', () => {
  assert.strictEqual(buildMergedFilterQuery_(['constructor', '__proto__', 'CONSTRUCTOR']), 'constructor OR __proto__');
});

testCase('one already consolidated filter is not offered as a merge group', () => {
  const entry = buildMergeableFilterEntry_({
    id: 'consolidated', criteria: { from: 'a@example.com OR b@example.com' },
    action: { addLabelIds: ['Label_1'] }
  });
  assert.deepStrictEqual(groupMergeableFilterEntries_([entry]), []);
});

testCase('system labels and extra actions remain ineligible for merging', () => {
  ['INBOX', 'SPAM', 'TRASH', 'CATEGORY_UPDATES'].forEach(label => {
    assert.strictEqual(buildMergeableFilterEntry_({
      criteria: { from: 'a@example.com' }, action: { addLabelIds: [label] }
    }), null);
  });
  assert.strictEqual(buildMergeableFilterEntry_({
    criteria: { from: 'a@example.com' }, action: { addLabelIds: ['Label_1'], forward: 'elsewhere@example.com' }
  }), null);
});

printSummary('helper test suite');
