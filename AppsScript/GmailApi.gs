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

function createAddressFilter_(direction, address, labelId, neverSpam) {
  var criteria = {};
  criteria[direction === 'to' ? 'to' : 'from'] = address;

  return Gmail.Users.Settings.Filters.create({
    criteria: criteria,
    action: buildAddressFilterAction_(labelId, true, neverSpam)
  }, 'me');
}


function createMergedAddressFilterUnchecked_(direction, addresses, labelId, archives, neverSpam) {
  var action = buildAddressFilterAction_(labelId, archives, neverSpam);

  var criteria = {};
  criteria[direction === 'to' ? 'to' : 'from'] = buildMergedFilterQuery_(addresses);

  return Gmail.Users.Settings.Filters.create({
    criteria: criteria,
    action: action
  }, 'me');
}

function buildAddressFilterAction_(labelId, archives, neverSpam) {
  var removeLabelIds = [];
  if (archives) {
    removeLabelIds.push(INBOX_LABEL_ID_);
  }
  if (neverSpam) {
    removeLabelIds.push(SPAM_LABEL_ID_);
  }

  return removeLabelIds.length
    ? { addLabelIds: [labelId], removeLabelIds: removeLabelIds }
    : { addLabelIds: [labelId] };
}

function mergeAllAddressFiltersSafely_() {
  var beforeFilters = listRawFilters_();
  var groups = buildMergeableGroups_(beforeFilters);

  if (!groups.length) {
    return {
      created: 0,
      deleted: 0,
      skipped: beforeFilters.length,
      message: 'No safely mergeable address filter groups were found.'
    };
  }

  return replaceMergeGroupsSafely_(beforeFilters, groups, 'merge');
}

function mergeAddressFilterGroupSafely_(direction, labelId, archives, neverSpam, addresses) {
  var beforeFilters = listRawFilters_();
  var groups = buildMergeableGroups_(beforeFilters);
  var target = findMergeableGroup_(groups, direction, labelId, archives, neverSpam, addresses);

  if (!target) {
    return {
      created: 0,
      deleted: 0,
      skipped: beforeFilters.length,
      message: 'No safely mergeable source filters were found for this label group.'
    };
  }

  return replaceMergeGroupsSafely_(beforeFilters, [target], 'label-merge');
}

function canSafelyMergeDashboardGroup_(dashboardGroup, direction) {
  return canSafelyMergeDashboardGroupFromMergeableGroups_(
    buildMergeableGroups_(listRawFilters_()),
    dashboardGroup,
    direction
  );
}

function getDashboardMergeEligibility_(dashboardGroup) {
  var groups = buildMergeableGroups_(listRawFilters_());
  return {
    from: canSafelyMergeDashboardGroupFromMergeableGroups_(groups, dashboardGroup, 'from'),
    to: canSafelyMergeDashboardGroupFromMergeableGroups_(groups, dashboardGroup, 'to')
  };
}

function canSafelyMergeDashboardGroupFromMergeableGroups_(groups, dashboardGroup, direction) {
  if (!dashboardGroup || !dashboardGroup.labelId) {
    return false;
  }

  var addresses = direction === 'to' ? dashboardGroup.to : dashboardGroup.from;
  if (!addresses || addresses.length < 2) {
    return false;
  }

  return Boolean(findMergeableGroup_(
    groups,
    direction,
    dashboardGroup.labelId,
    dashboardGroup.archives,
    dashboardGroup.neverSpam,
    addresses
  ));
}

function findMergeableGroup_(groups, direction, labelId, archives, neverSpam, addresses) {
  var targetKey = [labelId, direction, archives ? 'archive' : 'inbox', neverSpam ? 'never-spam' : 'normal-spam'].join('::');
  return groups.filter(function(group) {
    return group.key === targetKey && sameAddressSet_(group.addresses, addresses);
  })[0];
}

function buildMergeableGroups_(filters) {
  return groupMergeableFilterEntries_(filters
    .map(buildMergeableFilterEntry_)
    .filter(function(entry) {
      return Boolean(entry);
    }));
}

function replaceMergeGroupsSafely_(beforeFilters, groups, reason) {
  var lock = LockService.getUserLock();
  lock.waitLock(30000);
  try {
    var replacements = groups.map(function(group) {
      var existing = findFilterCoveringGroup_(beforeFilters, group);
      return {
        group: group,
        filter: existing || createMergedAddressFilterUnchecked_(group.direction, group.addresses, group.labelId, group.archives, group.neverSpam),
        created: !existing
      };
    });

    var afterCreateFilters = listRawFilters_();
    var verification = verifyReplacementFilters_(afterCreateFilters, replacements);
    if (!verification.ok) {
      removeCreatedReplacementFilters_(replacements);
      return {
        created: 0,
        deleted: 0,
        skipped: beforeFilters.length,
        message: verification.message
      };
    }

    var deleteIds = groups.reduce(function(ids, group) {
      return ids.concat(group.filterIds);
    }, []);
    deleteIds = uniqueStrings_(deleteIds);
    var keeperIds = replacements.map(function(replacement) {
      return replacement.filter.id;
    });
    deleteIds = deleteIds.filter(function(filterId) {
      return keeperIds.indexOf(filterId) === -1;
    });

    var deletedFilters = beforeFilters.filter(function(filter) {
      return deleteIds.indexOf(filter.id) !== -1;
    });
    var removedIds = [];
    for (var i = 0; i < deleteIds.length; i += 1) {
      try {
        Gmail.Users.Settings.Filters.remove('me', deleteIds[i]);
        removedIds.push(deleteIds[i]);
      } catch (err) {
        restoreRemovedFilters_(deletedFilters, removedIds);
        removeCreatedReplacementFilters_(replacements);
        throw new Error('Could not remove source filter ' + deleteIds[i] + ': ' + err.message + '. Previously removed source filters were recreated.');
      }
    }

    var afterDeleteFilters = listRawFilters_();
    var afterDeleteIds = afterDeleteFilters.map(function(filter) {
      return filter.id;
    });
    var actuallyRemovedIds = deleteIds.filter(function(filterId) {
      return afterDeleteIds.indexOf(filterId) === -1;
    });
    var removalVerification = verifySourceFiltersRemoved_(afterDeleteFilters, deleteIds);
    if (!removalVerification.ok) {
      restoreRemovedFilters_(deletedFilters, actuallyRemovedIds);
      removeCreatedReplacementFilters_(replacements);
      throw new Error(removalVerification.message);
    }
    var afterVerification = verifyReplacementFilters_(afterDeleteFilters, replacements);

    if (!afterVerification.ok) {
      restoreRemovedFilters_(deletedFilters, actuallyRemovedIds);
      removeCreatedReplacementFilters_(replacements);
      throw new Error('Merge created filters and deleted originals, but final verification failed: ' + afterVerification.message);
    }

    var undoAvailable = saveMergeSnapshot_({
      reason: reason,
      createdFilterIds: replacements.filter(function(replacement) {
        return replacement.created;
      }).map(function(replacement) {
        return replacement.filter.id;
      }),
      deletedFilters: deletedFilters
    });

    return {
      created: replacements.filter(function(replacement) {
        return replacement.created;
      }).length,
      deleted: deleteIds.length,
      skipped: beforeFilters.length - deleteIds.length,
      message: 'Merged ' + deleteIds.length + ' old filters into ' + replacements.length + ' consolidated filters.' +
        (undoAvailable ? ' Temporary undo is available in Tools.' : ' Temporary undo could not be saved.')
    };
  } finally {
    lock.releaseLock();
  }
}

function restoreRemovedFilters_(deletedFilters, removedIds) {
  deletedFilters.forEach(function(filter) {
    if (removedIds.indexOf(filter.id) !== -1) {
      Gmail.Users.Settings.Filters.create({
        criteria: filter.criteria || {},
        action: filter.action || {}
      }, 'me');
    }
  });
}

function removeCreatedReplacementFilters_(replacements) {
  replacements.forEach(function(replacement) {
    if (replacement.created && replacement.filter && replacement.filter.id) {
      try {
        Gmail.Users.Settings.Filters.remove('me', replacement.filter.id);
      } catch (err) {
        console.warn('Could not remove replacement filter ' + replacement.filter.id + ': ' + err.message);
      }
    }
  });
}

function saveMergeSnapshot_(snapshot) {
  try {
    var cache = CacheService.getUserCache();
    cache.put(
      MERGE_SNAPSHOT_CACHE_KEY_,
      JSON.stringify(snapshot),
      MERGE_SNAPSHOT_CACHE_SECONDS_
    );
    return Boolean(cache.get(MERGE_SNAPSHOT_CACHE_KEY_));
  } catch (err) {
    console.warn('Could not save merge undo snapshot: ' + err.message);
    return false;
  }
}

function undoLastMerge_() {
  var cache = CacheService.getUserCache();
  var value = cache.get(MERGE_SNAPSHOT_CACHE_KEY_);
  if (!value) {
    return { message: 'No temporary merge snapshot is available.' };
  }

  var snapshot = JSON.parse(value);
  var restored = 0;
  (snapshot.deletedFilters || []).forEach(function(filter) {
    Gmail.Users.Settings.Filters.create({
      criteria: filter.criteria || {},
      action: filter.action || {}
    }, 'me');
    restored += 1;
  });

  var currentIds = listRawFilters_().map(function(filter) {
    return filter.id;
  });
  var removed = 0;
  (snapshot.createdFilterIds || []).forEach(function(filterId) {
    if (currentIds.indexOf(filterId) !== -1) {
      Gmail.Users.Settings.Filters.remove('me', filterId);
      removed += 1;
    }
  });
  cache.remove(MERGE_SNAPSHOT_CACHE_KEY_);

  return {
    message: 'Restored ' + restored + ' source filters and removed ' + removed + ' merged filters.'
  };
}

function findFilterCoveringGroup_(filters, group) {
  for (var i = 0; i < filters.length; i += 1) {
    if (filterCoversAddressSet_(
      filters[i],
      group.direction,
      group.labelId,
      group.archives,
      group.neverSpam,
      group.addresses
    )) {
      return filters[i];
    }
  }

  return null;
}

function verifySourceFiltersRemoved_(filters, sourceIds) {
  var remainingIds = filters.map(function(filter) {
    return filter.id;
  });
  var notRemoved = sourceIds.filter(function(filterId) {
    return remainingIds.indexOf(filterId) !== -1;
  });

  if (notRemoved.length) {
    return {
      ok: false,
      message: 'Gmail did not remove source filters: ' + notRemoved.join(', ')
    };
  }

  return { ok: true, message: 'All source filters were removed.' };
}

function verifyReplacementFilters_(filters, replacements) {
  var filtersById = filters.reduce(function(map, filter) {
    map[filter.id] = filter;
    return map;
  }, {});

  for (var i = 0; i < replacements.length; i += 1) {
    var replacement = replacements[i];
    var current = filtersById[replacement.filter.id];
    if (!current) {
      return {
        ok: false,
        message: 'Created replacement filter is missing for ' + replacement.group.key + '. Originals were left untouched.'
      };
    }

    if (!filterCoversAddressSet_(
      current,
      replacement.group.direction,
      replacement.group.labelId,
      replacement.group.archives,
      replacement.group.neverSpam,
      replacement.group.addresses
    )) {
      return {
        ok: false,
        message: 'Created replacement filter does not cover the original matches for ' + replacement.group.key + '. Originals were left untouched.'
      };
    }
  }

  return { ok: true, message: 'Created replacement filters cover the original matches.' };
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

  var file = Drive.Files.create({
    name: fileName,
    mimeType: 'application/json'
  }, blob, {
    fields: 'id,name,webViewLink'
  });
  return {
    getName: function() {
      return file.name;
    },
    getUrl: function() {
      return file.webViewLink || ('https://drive.google.com/open?id=' + file.id);
    }
  };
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
