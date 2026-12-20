function onHomepage(e) {
  return withAuthorization_('buildDashboardCard_', e);
}

function onGmailMessageOpen(e) {
  return withAuthorization_('buildMessageCard_', e);
}

function readFilterDefaults_() {
  var saved = {};
  try {
    saved = JSON.parse(PropertiesService.getUserProperties().getProperty(FILTER_DEFAULTS_KEY_)) || {};
  } catch (err) {
    // Keep the form usable if preferences are temporarily unavailable.
  }
  return {
    direction: saved.direction === 'to' ? 'to' : 'from',
    archives: saved.archives !== false,
    applyExisting: saved.applyExisting === true,
    neverSpam: saved.neverSpam === true
  };
}

function showPreferencesCard() {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildPreferencesCard_()))
    .build();
}

function validFilterChoices_(form) {
  return ['from', 'to'].includes(form.direction) && ['skip', 'keep'].includes(form.inbox);
}

function saveFilterPreferences(e) {
  var form = getFormInputs_(e);
  if (!validFilterChoices_(form)) {
    return buildErrorResponse_('Choose a match type and Inbox setting.');
  }
  try {
    PropertiesService.getUserProperties().setProperty(FILTER_DEFAULTS_KEY_, JSON.stringify(filterOptions_(form)));
  } catch (err) {
    return buildErrorResponse_('Could not save preferences. Please try again.');
  }
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText('Preferences saved for new filters.'))
    .setNavigation(CardService.newNavigation().popCard())
    .build();
}

function showCreateFilterCard(e) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildCreateFilterCard_(getActionParams_(e))))
    .build();
}

function createFilterFromForm(e) {
  var form = getFormInputs_(e);
  if (!validFilterChoices_(form)) {
    return buildErrorResponse_('Reopen the filter form and check the match and Inbox choices.');
  }
  var params = getActionParams_(e);
  var payload = normalizeFilterRequest_(form, params);

  if (!payload.address) {
    return buildErrorResponse_('Choose or enter an email address before creating a filter.');
  }

  if (!payload.existingLabelId && !payload.newLabelName) {
    return buildErrorResponse_('Choose an existing label or enter a new label name.');
  }

  var labelMap;
  var label;
  try {
    if (payload.newLabelName) {
      label = createUserLabel_(payload.newLabelName);
    } else {
      labelMap = getLabelMap_();
      label = labelMap[payload.existingLabelId];
    }
  } catch (err) {
    return buildErrorResponse_('Could not confirm the label. Reload labels before retrying. No filter was submitted.');
  }

  if (!label || !label.id || (!payload.newLabelName && label.type !== 'user')) {
    return buildErrorResponse_('That label could not be found. Reload filters and try again.');
  }

  try {
    var created = createAddressFilter_(payload.direction, payload.address, label.id, payload.neverSpam, payload.archives);
    if (!created || !created.id) throw new Error('Missing filter ID');
  } catch (err) {
    return buildErrorResponse_('Could not confirm the filter. Check Gmail filters before retrying. Existing mail was left alone.' +
      (payload.newLabelName ? ' The new label was created.' : ''));
  }
  var backfillCount = 0;
  var backfillError = '';
  if (payload.applyExisting) {
    try {
      backfillCount = backfillAddressFilter_(payload.direction, payload.address, label.id, payload.archives);
    } catch (err) {
      backfillError = err.message || 'Check the label in Gmail.';
    }
  }

  return dashboardAfterChange_(buildCreateFilterSuccessMessage_(payload.address, backfillCount, backfillError), labelMap, {
    labelId: label.id, archives: payload.archives, neverSpam: payload.neverSpam
  });
}

function dashboardAfterChange_(message, labelMap, focusGroup) {
  var navigation = CardService.newNavigation().popToRoot();
  try {
    navigation.updateCard(buildDashboardCard_(labelMap, 0, focusGroup));
  } catch (err) {
    message += ' Reload to see changes.';
  }
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(message))
    .setNavigation(navigation)
    .build();
}

function refreshDashboard(e) {
  invalidateLabels_();
  return renderDashboardPage_(e, true);
}

function showDashboardPage(e) {
  return renderDashboardPage_(e, false);
}

function renderDashboardPage_(e, forceRefresh) {
  var page = getActionParams_(e).page;
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(buildDashboardCard_(null, page, null, forceRefresh)))
    .build();
}

function showToolsCard() {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildToolsCard_()))
    .build();
}

function showMergeAllConfirmCard() {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildMergeAllConfirmCard_()))
    .build();
}

function mergeAllDashboardFilters() {
  try {
    var result = mergeAllAddressFiltersSafely_();

    return dashboardAfterChange_(result.message);
  } catch (err) {
    return buildErrorResponse_('Merge failed: ' + err.message);
  }
}

function undoLastMerge() {
  try {
    var result = undoLastMerge_();
    return dashboardAfterChange_(result.message);
  } catch (err) {
    return buildErrorResponse_('Undo failed: ' + err.message);
  }
}

function exportFilters() {
  try {
    var file = exportFiltersToDrive_();
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Export saved to Drive: ' + file.name))
      .setOpenLink(CardService.newOpenLink().setUrl(file.url))
      .build();
  } catch (err) {
    return buildErrorResponse_('Export failed: ' + err.message);
  }
}

function showImportFiltersCard() {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildImportFiltersCard_()))
    .build();
}

function importFiltersFromForm(e) {
  var form = getFormInputs_(e);
  try {
    var created = importFiltersFromJson_(form.filtersJson || '');
    return dashboardAfterChange_('Imported ' + created + ' filters.');
  } catch (err) {
    return buildErrorResponse_('Import failed: ' + err.message);
  }
}

function expandDashboardGroup(e) {
  var params = getActionParams_(e);
  var filters = listRawFilters_();
  var display = {};
  var group = findDashboardGroup_(params.expandedGroup, filters, display);

  if (!group) {
    return buildErrorResponse_('That label group could not be found. Reload filters and try again.');
  }

  prepareLabelColors_([group], display.labels);
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildExpandedGroupCard_(group, filters)))
    .build();
}

function createMergedDashboardFilter(e) {
  var params = getActionParams_(e);
  var group = findDashboardGroup_(params.groupKey);
  var direction = params.direction === 'to' ? 'to' : 'from';

  if (!group || !group.labelId) {
    return buildErrorResponse_('Could not find a label-backed group to merge.');
  }

  var addresses = direction === 'to' ? group.to : group.from;
  if (addresses.length < 2) {
    return buildErrorResponse_('At least two addresses are needed to create a merged filter.');
  }

  try {
    var result = mergeAddressFilterGroupSafely_(direction, group.labelId, group.archives, group.neverSpam, addresses);
    return dashboardAfterChange_(result.message);
  } catch (err) {
    return buildErrorResponse_('Merge failed: ' + err.message);
  }
}

function findDashboardGroup_(key, filters, display) {
  return groupAddressFilters_(listAddressFilters_(filters, null, false, display)).filter(function(group) {
    return group.key === key;
  })[0];
}

function withAuthorization_(builderName, e) {
  try {
    ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, REQUIRED_SCOPES_);
  } catch (err) {
    return buildAuthorizationCard_(err);
  }

  try {
    if (builderName === 'buildDashboardCard_') {
      return buildDashboardCard_();
    }
    return buildMessageCard_(e);
  } catch (err) {
    return buildErrorCard_('Better Filters could not load', err.message);
  }
}

function buildCreateFilterSuccessMessage_(address, backfillCount, backfillError) {
  var message = 'Filter created for ' + address;
  if (backfillError) {
    return message + '. Could not confirm the update to existing mail. ' + backfillError;
  }
  return message + (backfillCount ? '; updated ' + backfillCount + ' existing messages.' : '.');
}
