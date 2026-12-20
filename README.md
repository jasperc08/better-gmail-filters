# Better Filters for Gmail

[Apps Script source](AppsScript/) · [Changelog](CHANGELOG.md) · [MIT License](LICENSE)

I built this Gmail add-on to file recurring mail by sender and see which addresses go to each label. Open a message, choose the sender or a recipient, and pick an existing label or create one.

## Using the add-on

Under **Tools → Preferences**, choose whether to match senders or recipients, skip the Inbox, apply the rule to existing mail, and keep future matches out of Spam. You can override any default when creating a filter.

The dashboard groups rules by label. **Tools** also lets you export filters to Google Drive as JSON, import an export, or merge compatible rules. Export first if you need a lasting backup. Undo is temporary.

## Installation

1. Create a [Google Apps Script project](https://script.google.com/) and copy in the six scripts and [manifest](AppsScript/appsscript.json). Enable manifest visibility in Project Settings.
2. The manifest includes the Gmail and Drive advanced services. If you use a standard Google Cloud project, enable both APIs there.
3. Choose **Deploy → Test deployments → Install**, refresh Gmail, and open the add-on in the sidebar.

## Tests

Run `npm test` from the repository root with Node.js. The tests simulate Gmail, Drive, and the sidebar locally.
