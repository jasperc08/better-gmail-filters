function buildDashboardCard_(labelMap, requestedPage, focusGroup, forceRefresh) {
  var display = {};
  var filters = listAddressFilters_(null, labelMap, forceRefresh, display);
  var groups = groupAddressFilters_(filters);
  var pages = Math.ceil(groups.length / DASHBOARD_PAGE_SIZE_);
  var page = Math.max(0, Math.min(Math.floor(Number(requestedPage) || 0), pages - 1));
  if (pages > 1) {
    groups.sort(function(a, b) {
      return a.label.localeCompare(b.label) || a.key.localeCompare(b.key);
    });
    if (focusGroup) {
      var index = groups.findIndex(function(group) {
        return group.labelId === focusGroup.labelId && group.archives === focusGroup.archives && group.neverSpam === focusGroup.neverSpam;
      });
      if (index >= 0) page = Math.floor(index / DASHBOARD_PAGE_SIZE_);
    }
  }
  var start = page * DASHBOARD_PAGE_SIZE_;
  var summary = groups.length + (groups.length === 1 ? ' group' : ' groups');
  summary += pages > 1 ? ' · Page ' + (page + 1) + ' of ' + pages
    : ' · ' + filters.length + (filters.length === 1 ? ' match' : ' matches');
  var card = CardService.newCardBuilder()
    .addSection(buildDashboardActionsSection_(page, summary));

  if (!filters.length) {
    card.addSection(CardService.newCardSection()
      .addWidget(CardService.newTextParagraph().setText('No sender or recipient filters found. Open an email to filter its sender, or choose New filter. Other types of Gmail filters are not shown here.')));
    return card.build();
  }

  var visible = groups.slice(start, start + DASHBOARD_PAGE_SIZE_);
  prepareLabelColors_(visible, display.labels, forceRefresh);
  visible.forEach(function(group) {
    card.addSection(buildDashboardGroupSection_(group));
  });

  if (pages > 1) {
    var buttons = CardService.newButtonSet();
    function addPageButton(title, target) {
      buttons.addButton(CardService.newTextButton().setText(title)
        .setOnClickAction(CardService.newAction().setFunctionName('showDashboardPage')
          .setParameters({ page: String(target) })));
    }
    if (page > 0) addPageButton('Previous', page - 1);
    if (page + 1 < pages) addPageButton('Next', page + 1);
    card.addSection(CardService.newCardSection().addWidget(buttons));
  }
  return card.build();
}

function buildMessageCard_(e) {
  var addresses = getCurrentMessageAddresses_(e);
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle('Filter future messages')
      .setSubtitle('Choose a sender or recipient'));

  addSenderPrimarySection_(card, addresses.from);
  addRecipientSection_(card, 'Recipients', uniqueAddresses_(addresses.to.concat(addresses.cc)));

  card.addSection(CardService.newCardSection()
    .addWidget(CardService.newTextButton()
      .setText('Custom filter')
      .setOnClickAction(CardService.newAction().setFunctionName('showCreateFilterCard'))));

  return card.build();
}

function matchInput_(direction) {
  return CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.RADIO_BUTTON)
    .setTitle('Match')
    .setFieldName('direction')
    .addItem('Sender address', 'from', direction !== 'to')
    .addItem('Recipient address', 'to', direction === 'to');
}

function addFilterOptions_(section, options) {
  section.addWidget(CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.RADIO_BUTTON)
    .setTitle('Inbox')
    .setFieldName('inbox')
    .addItem('Skip Inbox (archive)', 'skip', options.archives)
    .addItem('Keep in Inbox', 'keep', !options.archives));
  section.addWidget(CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.CHECK_BOX)
    .setTitle('Existing mail')
    .setFieldName('applyExisting')
    .addItem('Apply change to ' + MAX_BACKFILL_MESSAGES_ + ' matches.', 'true', options.applyExisting));
  section.addWidget(CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.CHECK_BOX)
    .setTitle('Future mail')
    .setFieldName('neverSpam')
    .addItem('Never send matching mail to Spam', 'true', options.neverSpam));
}

function buildPreferencesCard_() {
  var options = readFilterDefaults_();
  var section = CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText(
      'Choose starting settings for new filters. Selecting a sender or recipient in a message overrides the match type. Existing filters stay as they are.'
    ))
    .addWidget(matchInput_(options.direction));
  addFilterOptions_(section, options);
  section.addWidget(CardService.newTextButton()
    .setText('Save preferences')
    .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
    .setOnClickAction(CardService.newAction().setFunctionName('saveFilterPreferences')));
  return CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader().setTitle('Preferences').setSubtitle('Your filter defaults'))
    .addSection(section).build();
}

function buildCreateFilterCard_(params) {
  params = params || {};
  var labels = listUserLabels_(true);
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle('Create filter')
      .setSubtitle('Changes here apply to this filter only'));

  var options = readFilterDefaults_();
  var direction = params.direction || options.direction;
  var section = CardService.newCardSection().addWidget(matchInput_(direction));

  section.addWidget(CardService.newTextInput()
    .setTitle('Email address')
    .setFieldName('manualAddress')
    .setValue(params.address || '')
    .setHint('name@example.com'));

  var labelSelect = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setTitle('Existing label')
    .setFieldName('labelId');
  labelSelect.addItem('Use a new label below', '', true);
  labels.forEach(function(label) {
    labelSelect.addItem(label.name, label.id, false);
  });
  section.addWidget(labelSelect);

  section.addWidget(CardService.newTextInput()
    .setTitle('Or create new label')
    .setFieldName('newLabelName')
    .setHint('New label name'));

  addFilterOptions_(section, options);

  section.addWidget(CardService.newTextButton()
    .setText('Create filter')
    .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
    .setOnClickAction(CardService.newAction()
      .setFunctionName('createFilterFromForm')
      .setParameters({ direction: direction })));

  card.addSection(section);
  return card.build();
}

function buildAuthorizationCard_(err) {
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle('Authorization needed')
      .setSubtitle('Grant Gmail access to manage filters and labels'));

  var section = CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText(
      'This add-on reads message metadata, manages filters and labels, and can label and archive existing mail. Drive permission is used to save filter exports when you request them.'
    ));

  var authUrl = getAuthorizationUrl_();
  if (authUrl) {
    section.addWidget(CardService.newTextButton()
      .setText('Authorize')
      .setOpenLink(CardService.newOpenLink().setUrl(authUrl)));
  }

  if (err && err.message) {
    section.addWidget(CardService.newTextParagraph().setText(escapeHtml_(err.message)));
  }

  card.addSection(section);
  return card.build();
}

function buildErrorCard_(title, message) {
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle(title || 'Something went wrong')
      .setSubtitle('Reload or try again in a moment'));

  card.addSection(CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText(escapeHtml_(message || 'An unexpected error occurred.')))
    .addWidget(CardService.newTextButton()
      .setText('Reload')
      .setOnClickAction(CardService.newAction().setFunctionName('refreshDashboard'))));

  return card.build();
}

function buildDashboardActionsSection_(page, summary) {
  return CardService.newCardSection()
    .addWidget(CardService.newDecoratedText()
      .setText(summary)
      .setButton(CardService.newTextButton()
        .setText('Reload')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setBackgroundColor('#526579')
        .setOnClickAction(CardService.newAction().setFunctionName('refreshDashboard')
          .setParameters({ page: String(page) }))))
    .addWidget(CardService.newButtonSet()
      .addButton(CardService.newTextButton()
        .setText('New filter')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(CardService.newAction().setFunctionName('showCreateFilterCard')))
      .addButton(CardService.newTextButton()
        .setText('Tools')
        .setOnClickAction(CardService.newAction().setFunctionName('showToolsCard'))));
}

function buildToolsCard_() {
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle('Tools')
      .setSubtitle('Preferences and filter management'));

  card.addSection(CardService.newCardSection()
    .addWidget(CardService.newTextButton()
      .setText('Preferences')
      .setOnClickAction(CardService.newAction().setFunctionName('showPreferencesCard'))));

  card.addSection(CardService.newCardSection()
    .addWidget(CardService.newDecoratedText()
      .setText('Export filters')
      .setBottomLabel('Save the current Gmail filter set as JSON in Drive.')
      .setButton(CardService.newTextButton()
        .setText('Export')
        .setOnClickAction(CardService.newAction().setFunctionName('exportFilters'))))
    .addWidget(CardService.newDecoratedText()
      .setText('Import filters')
      .setBottomLabel('Paste a JSON export to recreate filters and missing labels.')
      .setButton(CardService.newTextButton()
        .setText('Import')
        .setOnClickAction(CardService.newAction().setFunctionName('showImportFiltersCard'))))
    .addWidget(CardService.newDecoratedText()
      .setText('Merge all')
      .setBottomLabel('Create verified merged filters, then remove covered originals.')
      .setButton(CardService.newTextButton()
        .setText('Review')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(CardService.newAction().setFunctionName('showMergeAllConfirmCard'))))
    .addWidget(CardService.newDecoratedText()
      .setText('Undo last merge')
      .setBottomLabel('Best-effort recovery while the temporary merge snapshot is available.')
      .setButton(CardService.newTextButton()
        .setText('Undo')
        .setOnClickAction(CardService.newAction().setFunctionName('undoLastMerge')))));

  return card.build();
}

function buildMergeAllConfirmCard_() {
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle('Merge all filters')
      .setSubtitle('Review before changing Gmail filters'));
  var section = CardService.newCardSection()
    .addWidget(CardService.newTextParagraph().setText(
      'This verifies merged filters cover the same simple address rules, then removes only the covered originals. The add-on attempts to keep a temporary undo snapshot without creating Drive files.'
    ))
    .addWidget(CardService.newTextParagraph().setText(
      'Filters with extra conditions or actions are skipped. Filters with different Spam behavior remain separate.'
    ))
    .addWidget(CardService.newTextButton()
      .setText('Merge all')
      .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
      .setOnClickAction(CardService.newAction().setFunctionName('mergeAllDashboardFilters')));

  card.addSection(section);
  return card.build();
}

function buildImportFiltersCard_() {
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle('Import filters')
      .setSubtitle('Paste JSON exported by this add-on'));
  var section = CardService.newCardSection()
    .addWidget(CardService.newTextInput()
      .setTitle('Filters JSON')
      .setFieldName('filtersJson')
      .setMultiline(true)
      .setHint('{ "version": 1, "filters": [...] }'))
    .addWidget(CardService.newTextParagraph().setText(
      'Import creates missing labels and skips exact matches. Review the export first. Rules can forward or delete incoming mail.'
    ))
    .addWidget(CardService.newTextButton()
      .setText('Import filters')
      .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
      .setOnClickAction(CardService.newAction().setFunctionName('importFiltersFromForm')));

  card.addSection(section);
  return card.build();
}

function buildDashboardGroupSection_(group) {
  var section = CardService.newCardSection();

  section.addWidget(CardService.newDecoratedText()
    .setText(buildLabelChipHtml_(group) + ' · ' + buildGroupSummary_(group))
    .setBottomLabel((group.archives ? 'Skips Inbox' : 'Keeps in Inbox') + (group.neverSpam ? ' - Never Spam' : ''))
    .setWrapText(true)
    .setButton(CardService.newTextButton()
      .setText('View rules')
      .setOnClickAction(CardService.newAction()
        .setFunctionName('expandDashboardGroup')
        .setParameters({ expandedGroup: group.key }))));

  addDashboardAddressList_(section, 'Senders', group.from, false);
  addDashboardAddressList_(section, 'Recipients', group.to, false);

  return section;
}

function buildExpandedGroupCard_(group, filters) {
  var eligibility = getDashboardMergeEligibility_(group, filters);
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle(group.label)
      .setSubtitle(group.from.length + ' sender, ' + group.to.length + ' recipient'));
  var section = CardService.newCardSection();

  section.addWidget(CardService.newTextParagraph().setText(buildLabelChipHtml_(group)));
  addDashboardAddressList_(section, 'Senders', group.from, true,
    eligibility.from ? { groupKey: group.key, direction: 'from' } : null);
  addDashboardAddressList_(section, 'Recipients', group.to, true,
    eligibility.to ? { groupKey: group.key, direction: 'to' } : null);

  card.addSection(section);
  return card.build();
}

function addDashboardAddressList_(section, title, addresses, expanded, mergeParams) {
  if (!addresses.length) {
    return;
  }

  var visibleAddresses = expanded ? addresses : addresses.slice(Math.max(addresses.length - 3, 0));
  section.addWidget(CardService.newDecoratedText()
    .setTopLabel(title)
    .setText(visibleAddresses.map(escapeHtml_).join('\n'))
    .setBottomLabel(addresses.length + ' total')
    .setWrapText(true));

  if (mergeParams && addresses.length > 1) {
    section.addWidget(CardService.newTextButton()
      .setText(mergeParams.direction === 'to' ? 'Merge recipients' : 'Merge senders')
      .setOnClickAction(CardService.newAction()
        .setFunctionName('createMergedDashboardFilter')
        .setParameters(mergeParams)));
  }
}

function addSenderPrimarySection_(card, addresses) {
  if (!addresses.length) {
    return;
  }

  var section = CardService.newCardSection().setHeader('Sender');
  addresses.forEach(function(address, index) {
    section.addWidget(CardService.newDecoratedText()
      .setText(escapeHtml_(address))
      .setBottomLabel(index === 0 ? 'Most common filter action' : '')
      .setButton(CardService.newTextButton()
        .setText('Filter sender')
        .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
        .setOnClickAction(CardService.newAction()
          .setFunctionName('showCreateFilterCard')
          .setParameters({ address: address, direction: 'from' }))));
  });
  card.addSection(section);
}

function addRecipientSection_(card, title, addresses) {
  if (!addresses.length) {
    return;
  }

  var section = CardService.newCardSection().setHeader(title);
  section.addWidget(CardService.newTextParagraph().setText(
    'Recipient rules match future mail sent to that address, regardless of sender. Choosing your own address can archive mail from many senders.'
  ));
  addresses.forEach(function(address) {
    section.addWidget(CardService.newDecoratedText()
      .setText(escapeHtml_(address))
      .setButton(CardService.newTextButton()
        .setText('Filter')
        .setOnClickAction(CardService.newAction()
          .setFunctionName('showCreateFilterCard')
          .setParameters({ address: address, direction: 'to' }))));
  });
  card.addSection(section);
}


function buildLabelChipHtml_(group) {
  var parts = group.labelParts || [{ name: group.label, color: group.labelColor }];
  return parts.map(function(part) {
    var background = part.color && part.color.backgroundColor || '#494a4b';
    return '<font color="' + escapeHtml_(background) + '">&#9679;</font> ' +
      '<b>' + escapeHtml_(part.name) + '</b>';
  }).join('<br>');
}

function buildGroupSummary_(group) {
  var total = group.from.length + group.to.length;
  return total + (total === 1 ? ' match' : ' matches');
}

function escapeHtml_(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
