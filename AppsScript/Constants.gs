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
