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

  createAddressFilter_(payload.direction, payload.address, label.id);
  var backfillCount = payload.applyExisting
    ? backfillAddressFilter_(payload.direction, payload.address, label.id)
    : 0;

  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(
      'Filter created for ' + payload.address + (backfillCount ? '; updated ' + backfillCount + ' existing messages.' : '.')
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
    var text = result.message;
    if (result.afterFile) {
      text += ' Exports saved before, after create, and after delete.';
    } else if (result.afterCreateFile) {
      text += ' Verification failed; before and after-create exports were saved. No old filters were deleted.';
    } else {
      text += ' Before export saved.';
    }

    return CardService.newActionResponseBuilder()
      .setNotification(CardService.newNotification().setText(text))
      .setNavigation(CardService.newNavigation().popToRoot().updateCard(buildDashboardCard_()))
      .build();
  } catch (err) {
    return buildErrorResponse_('Merge failed: ' + err.message);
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
  var filters = listAddressFilters_();
  var groups = groupAddressFilters_(filters);
  var group = groups.filter(function(candidate) {
    return candidate.key === params.expandedGroup;
  })[0];

  if (!group) {
    return buildErrorResponse_('That label group could not be found. Reload filters and try again.');
  }

  return CardService.newActionResponseBuilder()
    .setNavigation(CardService.newNavigation().pushCard(buildExpandedGroupCard_(group)))
    .build();
}

function createMergedDashboardFilter(e) {
  var params = getActionParams_(e);
  var filters = listAddressFilters_();
  var groups = groupAddressFilters_(filters);
  var group = groups.filter(function(candidate) {
    return candidate.key === params.groupKey;
  })[0];
  var direction = params.direction === 'to' ? 'to' : 'from';

  if (!group || !group.labelId) {
    return buildErrorResponse_('Could not find a label-backed group to merge.');
  }

  var addresses = direction === 'to' ? group.to : group.from;
  if (addresses.length < 2) {
    return buildErrorResponse_('At least two addresses are needed to create a merged filter.');
  }

  var result = createMergedAddressFilter_(direction, addresses, group.labelId, group.archives);
  var message = result.created
    ? 'Created one merged ' + direction + ' filter for ' + group.label + '. Originals were left untouched.'
    : 'A merged ' + direction + ' filter for ' + group.label + ' already exists.';

  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(message))
    .setNavigation(CardService.newNavigation().updateCard(buildDashboardCard_()))
    .build();
}

function withAuthorization_(builderName, e) {
  try {
    ScriptApp.requireScopes(ScriptApp.AuthMode.FULL, REQUIRED_SCOPES_);
    if (builderName === 'buildDashboardCard_') {
      return buildDashboardCard_(e);
    }
    return buildMessageCard_(e);
  } catch (err) {
    return buildAuthorizationCard_(err);
  }
}
