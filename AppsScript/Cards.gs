function buildDashboardCard_(e) {
  var filters = listAddressFilters_();
  var groups = groupAddressFilters_(filters);
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle('Better Filters')
      .setSubtitle(groups.length + ' labels - ' + filters.length + ' matches'));

  card.addSection(buildDashboardActionsSection_());

  if (!filters.length) {
    card.addSection(CardService.newCardSection()
      .addWidget(CardService.newTextParagraph().setText('No sender or recipient filters found yet.')));
    return card.build();
  }

  groups.forEach(function(group) {
    card.addSection(buildDashboardGroupSection_(group));
  });

  return card.build();
}

function buildMessageCard_(e) {
  var addresses = getCurrentMessageAddresses_(e);
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle('Filter this conversation')
      .setSubtitle('Route future mail into a label inbox'));

  addSenderPrimarySection_(card, addresses.from);
  addRecipientSection_(card, 'Recipients', addresses.to.concat(addresses.cc));

  card.addSection(CardService.newCardSection()
    .addWidget(CardService.newTextButton()
      .setText('Custom filter')
      .setOnClickAction(CardService.newAction().setFunctionName('showCreateFilterCard'))));

  return card.build();
}

function buildCreateFilterCard_(params) {
  params = params || {};
  var labels = listUserLabels_();
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle('Create filter')
      .setSubtitle('Label and archive matching mail'));

  var section = CardService.newCardSection();
  section.addWidget(CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.RADIO_BUTTON)
    .setTitle('Match')
    .setFieldName('direction')
    .addItem('Sender address', 'from', (params.direction || 'from') === 'from')
    .addItem('Recipient address', 'to', params.direction === 'to'));

  if (params.address) {
    section.addWidget(CardService.newSelectionInput()
      .setType(CardService.SelectionInputType.RADIO_BUTTON)
      .setTitle('Address')
      .setFieldName('address')
      .addItem(params.address, params.address, true));
  }

  section.addWidget(CardService.newTextInput()
    .setTitle(params.address ? 'Or enter a different address' : 'Email address')
    .setFieldName('manualAddress')
    .setHint('name@example.com'));

  var labelSelect = CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.DROPDOWN)
    .setTitle(' ')
    .setFieldName('labelId');
  labelSelect.addItem('Use a new label below', '', true);
  labels.forEach(function(label) {
    labelSelect.addItem(label.name, label.id, false);
  });
  section.addWidget(CardService.newTextParagraph().setText('<b>Existing label</b>'));
  section.addWidget(labelSelect);

  section.addWidget(CardService.newTextInput()
    .setTitle('Or create new label')
    .setFieldName('newLabelName')
    .setHint('New label name'));

  section.addWidget(CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.CHECK_BOX)
    .setTitle('Existing mail')
    .setFieldName('applyExisting')
    .addItem('Apply to existing matching messages', 'true', false));

  section.addWidget(CardService.newSelectionInput()
    .setType(CardService.SelectionInputType.CHECK_BOX)
    .setTitle('Spam')
    .setFieldName('neverSpam')
    .addItem('Never send matching mail to Spam', 'true', false));

  section.addWidget(CardService.newTextButton()
    .setText('Create filter')
    .setTextButtonStyle(CardService.TextButtonStyle.FILLED)
    .setOnClickAction(CardService.newAction()
      .setFunctionName('createFilterFromForm')
      .setParameters(params)));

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
      'This add-on needs permission to read message metadata, create filters, manage labels, and optionally apply labels to existing mail.'
    ));

  var authUrl = getAuthorizationUrl_();
  if (authUrl) {
    section.addWidget(CardService.newTextButton()
      .setText('Authorize')
      .setOpenLink(CardService.newOpenLink().setUrl(authUrl)));
  }

  if (err && err.message) {
    section.addWidget(CardService.newTextParagraph().setText(err.message));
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

function buildDashboardActionsSection_() {
  return CardService.newCardSection()
    .addWidget(CardService.newButtonSet()
      .addButton(CardService.newTextButton()
        .setText('Reload')
        .setOnClickAction(CardService.newAction().setFunctionName('refreshDashboard')))
      .addButton(CardService.newTextButton()
        .setText('New')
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
      .setSubtitle('Export, import, and safely merge filters'));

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
      'Import creates new filters and missing labels. It does not delete or update existing filters.'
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

  section.addWidget(CardService.newTextParagraph().setText(buildLabelChipHtml_(group)));
  section.addWidget(CardService.newDecoratedText()
    .setText(buildGroupSummary_(group))
    .setBottomLabel((group.archives ? 'Skips Inbox' : 'Keeps in Inbox') + (group.neverSpam ? ' - Never Spam' : ''))
    .setWrapText(true)
    .setButton(CardService.newTextButton()
      .setText('View label')
      .setOnClickAction(CardService.newAction()
        .setFunctionName('expandDashboardGroup')
        .setParameters({ expandedGroup: group.key }))));

  addDashboardAddressList_(section, 'Senders', group.from, false, group.key, false, false);
  addDashboardAddressList_(section, 'Recipients', group.to, false, group.key, false, false);

  return section;
}

function buildExpandedGroupCard_(group) {
  group = withDashboardMergeEligibility_(group);
  var card = CardService.newCardBuilder()
    .setHeader(CardService.newCardHeader()
      .setTitle(group.label)
      .setSubtitle(group.from.length + ' sender, ' + group.to.length + ' recipient'));
  var section = CardService.newCardSection();

  section.addWidget(CardService.newTextParagraph().setText(buildLabelChipHtml_(group)));
  addDashboardAddressList_(section, 'Senders', group.from, true, group.key, true, group.canMergeFrom);
  addDashboardAddressList_(section, 'Recipients', group.to, true, group.key, true, group.canMergeTo);

  card.addSection(section);
  return card.build();
}

function addDashboardAddressList_(section, title, addresses, expanded, groupKey, showMergeAction, canMerge) {
  if (!addresses.length) {
    return;
  }

  var visibleAddresses = expanded ? addresses : addresses.slice(Math.max(addresses.length - 3, 0));
  section.addWidget(CardService.newDecoratedText()
    .setTopLabel(title)
    .setText(visibleAddresses.join('\n'))
    .setBottomLabel(addresses.length + ' total')
    .setWrapText(true));

  if (!expanded && addresses.length > 3) {
    return;
  }

  var direction = title === 'Recipients' ? 'to' : 'from';
  if (showMergeAction && canMerge && addresses.length > 1) {
    section.addWidget(CardService.newTextButton()
      .setText(direction === 'to' ? 'Merge recipients' : 'Merge senders')
      .setOnClickAction(CardService.newAction()
        .setFunctionName('createMergedDashboardFilter')
        .setParameters({ groupKey: groupKey, direction: direction })));
  }
}

function withDashboardMergeEligibility_(group) {
  var eligibility = getDashboardMergeEligibility_(group);
  group.canMergeFrom = eligibility.from;
  group.canMergeTo = eligibility.to;
  return group;
}

function addSenderPrimarySection_(card, addresses) {
  if (!addresses.length) {
    return;
  }

  var section = CardService.newCardSection().setHeader('Sender');
  addresses.forEach(function(address, index) {
    section.addWidget(CardService.newDecoratedText()
      .setText(address)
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
  addresses.forEach(function(address) {
    section.addWidget(CardService.newDecoratedText()
      .setText(address)
      .setButton(CardService.newTextButton()
        .setText('Filter')
        .setOnClickAction(CardService.newAction()
          .setFunctionName('showCreateFilterCard')
          .setParameters({ address: address, direction: 'to' }))));
  });
  card.addSection(section);
}


function buildLabelChipHtml_(group) {
  var color = group.labelColor || {};
  var background = color.backgroundColor || '#f1f3f4';

  return '<font color="' + escapeHtml_(background) + '">&#9679;</font> ' +
    '<b><font color="#202124">' + escapeHtml_(group.label) + '</font></b>';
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
