function listAddressFilters_() {
  var filters = listRawFilters_();
  var labelMap = getLabelMap_();

  return filters
    .reduce(function(summaries, filter) {
      return summaries.concat(summarizeFiltersForDashboard_(filter, labelMap));
    }, []);
}

function listRawFilters_() {
  var response = Gmail.Users.Settings.Filters.list('me');
  return response.filter || [];
}

function createAddressFilter_(direction, address, labelId) {
  var criteria = {};
  criteria[direction === 'to' ? 'to' : 'from'] = address;

  return Gmail.Users.Settings.Filters.create({
    criteria: criteria,
    action: {
      addLabelIds: [labelId],
      removeLabelIds: [INBOX_LABEL_ID_]
    }
  }, 'me');
}

function createMergedAddressFilter_(direction, addresses, labelId, archives) {
  var existing = findMergedAddressFilter_(direction, addresses, labelId, archives);
  if (existing) {
    return {
      filter: existing,
      created: false
    };
  }

  var action = {
    addLabelIds: [labelId]
  };
  if (archives) {
    action.removeLabelIds = [INBOX_LABEL_ID_];
  }

  var criteria = {};
  criteria[direction === 'to' ? 'to' : 'from'] = buildMergedFilterQuery_(direction, addresses);

  return {
    filter: Gmail.Users.Settings.Filters.create({
      criteria: criteria,
      action: action
    }, 'me'),
    created: true
  };
}

function findMergedAddressFilter_(direction, addresses, labelId, archives) {
  var filters = listRawFilters_();
  for (var i = 0; i < filters.length; i += 1) {
    if (filterCoversAddressSet_(filters[i], direction, labelId, archives, addresses)) {
      return filters[i];
    }
  }

  return null;
}

function createMergedAddressFilterUnchecked_(direction, addresses, labelId, archives) {
  var action = {
    addLabelIds: [labelId]
  };
  if (archives) {
    action.removeLabelIds = [INBOX_LABEL_ID_];
  }

  var criteria = {};
  criteria[direction === 'to' ? 'to' : 'from'] = buildMergedFilterQuery_(direction, addresses);

  return Gmail.Users.Settings.Filters.create({
    criteria: criteria,
    action: action
  }, 'me');
}

function mergeAllAddressFiltersSafely_() {
  var beforeFilters = listRawFilters_();
  var beforeFile = exportFiltersToDriveFromFilters_(beforeFilters, 'before-merge');
  var entries = beforeFilters
    .map(buildMergeableFilterEntry_)
    .filter(function(entry) {
      return Boolean(entry);
    });
  var groups = groupMergeableFilterEntries_(entries);

  if (!groups.length) {
    return {
      beforeFile: beforeFile,
      afterFile: null,
      created: 0,
      deleted: 0,
      skipped: beforeFilters.length,
      message: 'No safely mergeable address filter groups were found.'
    };
  }

  var createdCount = 0;
  var keepFilterIds = [];
  groups.forEach(function(group) {
    var existing = findMergedAddressFilter_(group.direction, group.addresses, group.labelId, group.archives);
    if (existing) {
      keepFilterIds.push(existing.id);
    } else {
      var created = createMergedAddressFilterUnchecked_(group.direction, group.addresses, group.labelId, group.archives);
      keepFilterIds.push(created.id);
      createdCount += 1;
    }
  });

  var afterCreateFilters = listRawFilters_();
  var afterCreateFile = exportFiltersToDriveFromFilters_(afterCreateFilters, 'after-merge-create-before-delete');
  var verification = verifyMergedFiltersCoverGroups_(afterCreateFilters, groups);
  if (!verification.ok) {
    return {
      beforeFile: beforeFile,
      afterCreateFile: afterCreateFile,
      afterFile: null,
      created: createdCount,
      deleted: 0,
      skipped: beforeFilters.length,
      message: verification.message
    };
  }

  var deleteIds = groups.reduce(function(ids, group) {
    return ids.concat(group.filterIds);
  }, []);
  deleteIds = uniqueStrings_(deleteIds);
  deleteIds = deleteIds.filter(function(filterId) {
    return keepFilterIds.indexOf(filterId) === -1;
  });

  deleteIds.forEach(function(filterId) {
    Gmail.Users.Settings.Filters.remove('me', filterId);
  });

  var afterDeleteFilters = listRawFilters_();
  var afterFile = exportFiltersToDriveFromFilters_(afterDeleteFilters, 'after-merge');
  var afterVerification = verifyMergedFiltersCoverGroups_(afterDeleteFilters, groups);

  if (!afterVerification.ok) {
    throw new Error('Merge created filters and deleted originals, but final verification failed: ' + afterVerification.message);
  }

  return {
    beforeFile: beforeFile,
    afterCreateFile: afterCreateFile,
    afterFile: afterFile,
    created: createdCount,
    deleted: deleteIds.length,
    skipped: beforeFilters.length - deleteIds.length,
    message: 'Merged ' + deleteIds.length + ' old filters into ' + createdCount + ' new filters.'
  };
}

function verifyMergedFiltersCoverGroups_(filters, groups) {
  var entries = filters
    .map(buildMergeableFilterEntry_)
    .filter(function(entry) {
      return Boolean(entry);
    });
  var currentGroups = groupMergeableFilterEntries_(entries);
  var currentByKey = currentGroups.reduce(function(map, group) {
    map[group.key] = group;
    return map;
  }, {});

  for (var i = 0; i < groups.length; i += 1) {
    var expected = groups[i];
    var current = currentByKey[expected.key];
    if (!current) {
      return {
        ok: false,
        message: 'Merged group is missing for ' + expected.key + '. Originals were left untouched.'
      };
    }

    var missing = expected.addresses.filter(function(address) {
      return current.addresses.indexOf(address) === -1;
    });
    if (missing.length) {
      return {
        ok: false,
        message: 'Merged group ' + expected.key + ' is missing ' + missing.join(', ') + '. Originals were left untouched.'
      };
    }
  }

  return { ok: true, message: 'Merged filters cover the original address sets.' };
}

function exportFiltersToDrive_() {
  return exportFiltersToDriveFromFilters_(listRawFilters_(), 'manual');
}

function exportFiltersToDriveFromFilters_(filters, reason) {
  var labels = Gmail.Users.Labels.list('me').labels || [];
  var labelMap = labels.reduce(function(map, label) {
    map[label.id] = {
      id: label.id,
      name: label.name,
      type: label.type
    };
    return map;
  }, {});
  var exportPayload = {
    version: FILTER_EXPORT_VERSION_,
    exportedAt: new Date().toISOString(),
    reason: reason || 'manual',
    source: 'Better Filters for Gmail',
    filters: filters.map(function(filter) {
      return {
        id: filter.id,
        criteria: filter.criteria || {},
        action: filter.action || {},
        labelNames: (filter.action && filter.action.addLabelIds || []).map(function(labelId) {
          return labelMap[labelId] ? labelMap[labelId].name : labelId;
        })
      };
    })
  };
  var fileName = 'better-filters-gmail-export-' + (reason || 'manual') + '-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss') + '.json';
  var blob = Utilities.newBlob(JSON.stringify(exportPayload, null, 2), 'application/json', fileName);

  return DriveApp.createFile(blob);
}

function importFiltersFromJson_(jsonText) {
  var payload = JSON.parse(jsonText);
  if (!payload || !payload.filters || !payload.filters.length) {
    throw new Error('The JSON does not contain a filters array.');
  }

  var existingLabels = listUserLabels_();
  var labelByName = existingLabels.reduce(function(map, label) {
    map[label.name] = label;
    return map;
  }, {});
  var created = 0;

  payload.filters.forEach(function(filter) {
    var imported = {
      criteria: filter.criteria || {},
      action: rewriteImportedActionLabels_(filter.action || {}, filter.labelNames || [], labelByName)
    };
    Gmail.Users.Settings.Filters.create(imported, 'me');
    created += 1;
  });

  return created;
}

function rewriteImportedActionLabels_(action, labelNames, labelByName) {
  var rewritten = {};
  Object.keys(action).forEach(function(key) {
    if (key !== 'addLabelIds') {
      rewritten[key] = action[key];
    }
  });

  var addLabelIds = action.addLabelIds || [];
  var rewrittenAddLabelIds = addLabelIds.map(function(labelId, index) {
    var labelName = labelNames[index];
    if (!labelName || isSystemLabelId_(labelId)) {
      return labelId;
    }
    if (!labelByName[labelName]) {
      labelByName[labelName] = createUserLabel_(labelName);
    }
    return labelByName[labelName].id;
  });
  if (rewrittenAddLabelIds.length) {
    rewritten.addLabelIds = rewrittenAddLabelIds;
  }

  return rewritten;
}

function isSystemLabelId_(labelId) {
  return ['INBOX', 'SPAM', 'TRASH', 'UNREAD', 'STARRED', 'IMPORTANT', 'SENT', 'DRAFT', 'CATEGORY_PERSONAL', 'CATEGORY_SOCIAL', 'CATEGORY_PROMOTIONS', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS'].indexOf(labelId) !== -1;
}

function listUserLabels_() {
  var response = Gmail.Users.Labels.list('me');
  return (response.labels || [])
    .filter(function(label) {
      return label.type === 'user';
    })
    .sort(function(a, b) {
      return a.name.localeCompare(b.name);
    });
}

function getLabelMap_() {
  var response = Gmail.Users.Labels.list('me');
  var labels = response.labels || [];
  return labels.reduce(function(map, label) {
    map[label.id] = {
      id: label.id,
      name: label.name,
      type: label.type,
      color: label.color || null
    };
    return map;
  }, {});
}

function getLabelById_(labelId) {
  if (!labelId) {
    return null;
  }
  return Gmail.Users.Labels.get('me', labelId);
}

function createUserLabel_(name) {
  return Gmail.Users.Labels.create({
    name: name,
    labelListVisibility: 'labelShow',
    messageListVisibility: 'show'
  }, 'me');
}

function backfillAddressFilter_(direction, address, labelId) {
  var query = buildSearchQuery_(direction, address);
  var pageToken;
  var updated = 0;

  do {
    var response = Gmail.Users.Messages.list('me', {
      q: query,
      maxResults: Math.min(50, MAX_BACKFILL_MESSAGES_ - updated),
      pageToken: pageToken
    });
    var messages = response.messages || [];

    messages.forEach(function(message) {
      Gmail.Users.Messages.modify({
        addLabelIds: [labelId],
        removeLabelIds: [INBOX_LABEL_ID_]
      }, 'me', message.id);
      updated += 1;
    });

    pageToken = updated < MAX_BACKFILL_MESSAGES_ ? response.nextPageToken : null;
  } while (pageToken && updated < MAX_BACKFILL_MESSAGES_);

  return updated;
}

function getCurrentMessageAddresses_(e) {
  var gmailEvent = e && e.gmail ? e.gmail : {};
  if (!gmailEvent.accessToken || !gmailEvent.messageId) {
    return { from: [], to: [], cc: [] };
  }

  GmailApp.setCurrentMessageAccessToken(gmailEvent.accessToken);
  var message = GmailApp.getMessageById(gmailEvent.messageId);

  return {
    from: parseEmailAddresses_(message.getFrom()),
    to: parseEmailAddresses_(message.getTo()),
    cc: parseEmailAddresses_(message.getCc())
  };
}
