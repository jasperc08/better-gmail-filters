var REQUIRED_SCOPES_ = [
  'https://www.googleapis.com/auth/gmail.addons.execute',
  'https://www.googleapis.com/auth/gmail.addons.current.message.metadata',
  'https://www.googleapis.com/auth/gmail.settings.basic',
  'https://www.googleapis.com/auth/gmail.labels',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/drive.file'
];

var INBOX_LABEL_ID_ = 'INBOX';
var SPAM_LABEL_ID_ = 'SPAM';
var MAX_BACKFILL_MESSAGES_ = 100;
var FILTER_EXPORT_VERSION_ = 1;
var MERGE_SNAPSHOT_CACHE_KEY_ = 'last-merge-snapshot';
var MERGE_SNAPSHOT_CACHE_SECONDS_ = 21600;

var LABEL_CACHE_KEY_ = 'display-labels-v1';
var LABEL_CACHE_SECONDS_ = 300;
var DASHBOARD_PAGE_SIZE_ = 15;
var FILTER_DEFAULTS_KEY_ = 'filter-defaults-v1';
