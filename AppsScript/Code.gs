function onHomepage(e) {
  return withAuthorization_('buildDashboardCard_', e);
}

function onGmailMessageOpen(e) {
  return withAuthorization_('buildMessageCard_', e);
}

function showCreateFilterCard(e) {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildCreateFilterCard_(getActionParams_(e))))
    .build();
}

function createFilterFromForm(e) {
  var form = getFormInputs_(e);
  var params = getActionParams_(e);
  var payload = normalizeFilterRequest_(form, params);

  if (!payload.address) {
    return buildErrorResponse_('Choose or enter an email address before creating a filter.');
  }

  if (!payload.existingLabelId && !payload.newLabelName) {
    return buildErrorResponse_('Choose an existing label or enter a new label name.');
  }

  var label = payload.newLabelName
    ? createUserLabel_(payload.newLabelName)
    : getLabelById_(payload.existingLabelId);

  if (!label) {
    return buildErrorResponse_('That label could not be found. Reload filters and try again.');
  }

  createAddressFilter_(payload.direction, payload.address, label.id, payload.neverSpam);
  var backfillCount = 0;
  var backfillError = '';
  if (payload.applyExisting) {
    try {
      backfillCount = backfillAddressFilter_(payload.direction, payload.address, label.id);
    } catch (err) {
      backfillError = err.message;
    }
  }

  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(
      buildCreateFilterSuccessMessage_(payload.address, backfillCount, backfillError)
    ))
    .setNavigation(CardService.newNavigation().popToRoot().updateCard(buildDashboardCard_()))
    .build();
}

function refreshDashboard() {
  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().updateCard(buildDashboardCard_()))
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

    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText(result.message))
      .setNavigation(CardService.newNavigation().popToRoot().updateCard(buildDashboardCard_()))
      .build();
  } catch (err) {
    return buildErrorResponse_('Merge failed: ' + err.message);
  }
}

function undoLastMerge() {
  try {
    var result = undoLastMerge_();
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText(result.message))
      .setNavigation(CardService.newNavigation().popToRoot().updateCard(buildDashboardCard_()))
      .build();
  } catch (err) {
    return buildErrorResponse_('Undo failed: ' + err.message);
  }
}

function exportFilters() {
  try {
    var file = exportFiltersToDrive_();
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Export saved to Drive: ' + file.getName()))
      .setOpenLink(CardService.newOpenLink().setUrl(file.getUrl()))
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
    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText('Imported ' + created + ' filters.'))
      .setNavigation(CardService.newNavigation().popToRoot().updateCard(buildDashboardCard_()))
      .build();
  } catch (err) {
    return buildErrorResponse_('Import failed: ' + err.message);
  }
}

function expandDashboardGroup(e) {
  var params = getActionParams_(e);
  var group = findDashboardGroup_(params.expandedGroup);

  if (!group) {
    return buildErrorResponse_('That label group could not be found. Reload filters and try again.');
  }

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildExpandedGroupCard_(group)))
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

  var result = mergeAddressFilterGroupSafely_(direction, group.labelId, group.archives, group.neverSpam, addresses);

  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(result.message))
    .setNavigation(CardService.newNavigation().updateCard(buildDashboardCard_()))
    .build();
}

function findDashboardGroup_(key) {
  return groupAddressFilters_(listAddressFilters_()).filter(function(group) {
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
      return buildDashboardCard_(e);
    }
    return buildMessageCard_(e);
  } catch (err) {
    return buildErrorCard_('Better Filters could not load', err.message);
  }
}

function buildCreateFilterSuccessMessage_(address, backfillCount, backfillError) {
  var message = 'Filter created for ' + address;
  if (backfillError) {
    return message + ', but existing mail could not be updated: ' + backfillError;
  }
  return message + (backfillCount ? '; updated ' + backfillCount + ' existing messages.' : '.');
}
