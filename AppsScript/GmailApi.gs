function listAddressFilters_(filters, labelMap, forceRefresh, display) {
  var summaries = [];
  (filters || listRawFilters_()).forEach(function(filter) {
    var matches = dashboardMatches_(filter);
    if (!matches.length) return;
    if (!labelMap && filter.action && (filter.action.addLabelIds || []).length) {
      labelMap = getLabelMap_(!forceRefresh);
    }
    summarizeFiltersForDashboard_(filter, labelMap || {}, matches).forEach(function(row) {
      summaries.push(row);
    });
  });
  if (display) display.labels = labelMap;
  return summaries;
}

function listRawFilters_() {
  var response = Gmail.Users.Settings.Filters.list('me');
  return response.filter || [];
}

function createAddressFilter_(direction, address, labelId, neverSpam, archives) {
  var criteria = {};
  criteria[direction === 'to' ? 'to' : 'from'] = address;

  return Gmail.Users.Settings.Filters.create({
    criteria: criteria,
    action: buildAddressFilterAction_(labelId, archives !== false, neverSpam)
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

function withFilterLock_(operation) {
  var lock = LockService.getUserLock();
  lock.waitLock(5000);
  try {
    return operation();
  } finally {
    lock.releaseLock();
  }
}

function mergeAllAddressFiltersSafely_() {
  return mergeFiltersSafely_(null);
}

function mergeAddressFilterGroupSafely_(direction, labelId, archives, neverSpam, addresses) {
  return mergeFiltersSafely_({ direction: direction, labelId: labelId, archives: archives,
    neverSpam: neverSpam, addresses: addresses });
}

function mergeFiltersSafely_(selection) {
  return withFilterLock_(function() {
    var before = listRawFilters_();
    var groups = buildMergeableGroups_(before);
    if (selection) {
      var target = findMergeableGroup_(groups, selection.direction, selection.labelId,
        selection.archives, selection.neverSpam, selection.addresses);
      groups = target ? [target] : [];
    }
    if (!groups.length) {
      return { created: 0, deleted: 0, skipped: before.length,
        message: 'No compatible filter groups found. Reload to see current rules.' };
    }
    return replaceMergeGroupsSafely_(before, groups, selection ? 'label-merge' : 'merge');
  });
}

function getDashboardMergeEligibility_(dashboardGroup, filters) {
  var groups = buildMergeableGroups_(filters || listRawFilters_());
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
  var replacements = [];
  try {
    groups.forEach(function(group) {
      var existing = findFilterCoveringGroup_(beforeFilters, group);
      replacements.push({
        group: group,
        filter: existing || createMergedAddressFilterUnchecked_(group.direction, group.addresses, group.labelId, group.archives, group.neverSpam),
        created: !existing
      });
    });
    var verification = verifyReplacementFilters_(listRawFilters_(), replacements);
    if (!verification.ok) throw new Error(verification.message);
  } catch (err) {
    removeCreatedReplacementFilters_(replacements);
    throw err;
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
  try {
    deleteIds.forEach(function(id) {
      Gmail.Users.Settings.Filters.remove('me', id);
    });
    var after = listRawFilters_();
    var removal = verifySourceFiltersRemoved_(after, deleteIds);
    if (!removal.ok || !verifyReplacementFilters_(after, replacements).ok) {
      throw new Error('Gmail could not verify the merged rules.');
    }
  } catch (err) {
    // A timed-out removal may have succeeded. Keep coverage until originals are verified.
    try {
      restoreMissingFilters_(deletedFilters);
    } catch (restoreError) {
      throw new Error('Recovery incomplete. Check Gmail filters before retrying. Replacements were retained.');
    }
    removeCreatedReplacementFilters_(replacements);
    throw new Error('Original filters restored. ' + err.message);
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
}

// Ignore Gmail-assigned IDs and property order when retrying an interrupted operation.
function filterKey_(filter) {
  function entries(obj) {
    return Object.keys(obj).sort().map(function(key) {
      return [key, Array.isArray(obj[key]) ? obj[key].slice().sort() : obj[key]];
    });
  }
  return JSON.stringify([entries(filter.criteria || {}), entries(filter.action || {})]);
}

function restoreMissingFilters_(originals) {
  function missing(filters) {
    var counts = Object.create(null);
    filters.forEach(function(filter) {
      var key = filterKey_(filter);
      counts[key] = (counts[key] || 0) + 1;
    });
    return originals.filter(function(filter) {
      var key = filterKey_(filter);
      if (!counts[key]) return true;
      counts[key]--;
      return false;
    });
  }
  var pending = missing(listRawFilters_());
  pending.forEach(function(filter) {
    Gmail.Users.Settings.Filters.create({ criteria: filter.criteria, action: filter.action }, 'me');
  });
  var current = listRawFilters_();
  if (missing(current).length) throw new Error('Could not verify restored filters. Retry undo.');
  return { restored: pending.length, ids: current.map(function(filter) { return filter.id; }) };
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
    cache.remove(MERGE_SNAPSHOT_CACHE_KEY_);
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
  return withFilterLock_(restoreLastMerge_);
}

function restoreLastMerge_() {
  var cache = CacheService.getUserCache();
  var value = cache.get(MERGE_SNAPSHOT_CACHE_KEY_);
  if (!value) {
    return { message: 'No temporary merge snapshot is available.' };
  }

  var snapshot = JSON.parse(value);
  var recovery = restoreMissingFilters_(snapshot.deletedFilters);
  var removed = 0;
  (snapshot.createdFilterIds || []).forEach(function(filterId) {
    if (recovery.ids.indexOf(filterId) !== -1) {
      Gmail.Users.Settings.Filters.remove('me', filterId);
      removed += 1;
    }
  });
  if (removed && !verifySourceFiltersRemoved_(listRawFilters_(), snapshot.createdFilterIds).ok) {
    throw new Error('Original filters restored. Some merged filters remain. Retry undo.');
  }
  cache.remove(MERGE_SNAPSHOT_CACHE_KEY_);

  return {
    message: 'Restored ' + recovery.restored + ' source filters and removed ' + removed + ' merged filters.'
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
  }, Object.create(null));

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
  var filters = listRawFilters_();
  var labels = Gmail.Users.Labels.list('me').labels || [];
  var labelMap = labels.reduce(function(map, label) {
    map[label.id] = {
      id: label.id,
      name: label.name,
      type: label.type
    };
    return map;
  }, Object.create(null));
  var exportPayload = {
    version: FILTER_EXPORT_VERSION_,
    exportedAt: new Date().toISOString(),
    reason: 'manual',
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
  var fileName = 'better-filters-gmail-export-manual-' + Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyyMMdd-HHmmss') + '.json';
  var blob = Utilities.newBlob(JSON.stringify(exportPayload, null, 2), 'application/json', fileName);

  var file = Drive.Files.create({
    name: fileName,
    mimeType: 'application/json'
  }, blob, {
    fields: 'id,name,webViewLink'
  });
  return {
    name: file.name,
    url: file.webViewLink || ('https://drive.google.com/open?id=' + file.id)
  };
}

function importFiltersFromJson_(jsonText) {
  var payload = JSON.parse(jsonText);
  if (!payload || payload.version !== FILTER_EXPORT_VERSION_ ||
      !Array.isArray(payload.filters) || !payload.filters.length) {
    throw new Error('Choose a nonempty version ' + FILTER_EXPORT_VERSION_ + ' filter export.');
  }
  payload.filters.forEach(validateImportedFilter_);
  return withFilterLock_(function() { return importValidatedFilters_(payload.filters); });
}

function validateImportedFilter_(filter, index) {
  function text(value) {
    return typeof value === 'string' && value.trim().length > 0;
  }
  var criteria = filter && filter.criteria;
  var action = filter && filter.action;
  var validCriteria = criteria && Object.keys(criteria).some(function(key) {
    return text(criteria[key]) || criteria[key] === true || criteria[key] > 0;
  }) && Object.keys(criteria).every(function(key) {
    if (['hasAttachment', 'excludeChats'].includes(key)) return typeof criteria[key] === 'boolean';
    if (key === 'size') return Number.isSafeInteger(criteria[key]) && criteria[key] >= 0;
    if (key === 'sizeComparison') return ['larger', 'smaller'].includes(criteria[key]);
    return ['from', 'to', 'subject', 'query', 'negatedQuery'].includes(key) && text(criteria[key]);
  });
  var validAction = action && Object.keys(action).length && Object.keys(action).every(function(key) {
    if (key === 'forward') return text(action.forward);
    if (!['addLabelIds', 'removeLabelIds'].includes(key) ||
        !Array.isArray(action[key]) || !action[key].length) return false;
    return action[key].every(function(id, position) {
      return text(id) && (isSystemLabelId_(id) || (key === 'addLabelIds' &&
        Array.isArray(filter.labelNames) && text(filter.labelNames[position])));
    });
  });
  if (!validCriteria || !validAction) {
    throw new Error('Invalid or unsupported filter at position ' + (index + 1) + '. Nothing imported.');
  }
}

function importValidatedFilters_(filters) {
  var existing = new Set(listRawFilters_().map(filterKey_));
  var existingLabels = listUserLabels_();
  var labelByName = existingLabels.reduce(function(map, label) {
    map[label.name] = label;
    return map;
  }, Object.create(null));
  var created = 0;

  filters.forEach(function(filter, index) {
    try {
      var imported = {
        criteria: filter.criteria,
        action: rewriteImportedActionLabels_(filter.action, filter.labelNames || [], labelByName)
      };
      var key = filterKey_(imported);
      if (existing.has(key)) return;
      Gmail.Users.Settings.Filters.create(imported, 'me');
      existing.add(key);
      created++;
    } catch (err) {
      throw new Error('Stopped at filter ' + (index + 1) + '. Confirmed ' + created +
        ' new filters. New labels may remain. Retry skips exact matches. ' + err.message);
    }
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

// Only display paths opt into cached labels. Writes always resolve names and IDs live.
function readLabels_(allowCached) {
  if (allowCached) {
    try {
      var cached = JSON.parse(CacheService.getUserCache().get(LABEL_CACHE_KEY_));
      if (Array.isArray(cached) && cached.every(function(label) {
        return label && label.id && typeof label.name === 'string' && label.type;
      })) return cached;
    } catch (err) {
      // A cache miss or unreadable entry must never prevent a Gmail read.
    }
  }
  var labels = Gmail.Users.Labels.list('me', { fields: 'labels(id,name,type,color)' }).labels || [];
  try {
    CacheService.getUserCache().put(LABEL_CACHE_KEY_, JSON.stringify(labels), LABEL_CACHE_SECONDS_);
  } catch (err) {
    // Large label lists can exceed the cache limit.
  }
  return labels;
}

// Gmail may omit color from labels.list. Resolve only the labels on this card.
function prepareLabelColors_(groups, labels, forceRefresh) {
  if (!labels || !groups.length) return;
  var byName = Object.create(null);
  Object.keys(labels).forEach(function(id) {
    var label = labels[id];
    if (label.type === 'user') byName[label.name] = label;
  });
  var resolved = Object.create(null);
  function colorFor(label) {
    if (label.color && label.color.backgroundColor) return label.color;
    if (label.id in resolved) return resolved[label.id];
    var key = 'label-color-v1:' + label.id;
    try {
      var cache = CacheService.getUserCache();
      var cached = !forceRefresh && cache.get(key);
      if (cached) return resolved[label.id] = JSON.parse(cached);
    } catch (err) {
      // Cache availability must not block rendering.
    }
    var color;
    try {
      color = Gmail.Users.Labels.get('me', label.id, { fields: 'color' }).color || {};
    } catch (err) {
      return resolved[label.id] = {};
    }
    try {
      if (cache) cache.put(key, JSON.stringify(color), LABEL_CACHE_SECONDS_);
    } catch (err) {
      // Keep the fresh color for this render.
    }
    return resolved[label.id] = color;
  }
  groups.forEach(function(group) {
    var label = labels[group.labelId];
    if (!label || label.type !== 'user') return;
    var split = label.name.lastIndexOf('/');
    var parent = split > 0 && byName[label.name.slice(0, split)];
    group.labelParts = parent ? [
      { name: parent.name, color: colorFor(parent) },
      { name: label.name.slice(split + 1), color: colorFor(label) }
    ] : [{ name: label.name, color: colorFor(label) }];
  });
}

function invalidateLabels_() {
  try {
    CacheService.getUserCache().remove(LABEL_CACHE_KEY_);
  } catch (err) {
    // The display cache also expires automatically.
  }
}

function listUserLabels_(allowCached) {
  return readLabels_(allowCached)
    .filter(function(label) {
      return label.type === 'user';
    })
    .sort(function(a, b) {
      return a.name.localeCompare(b.name);
    });
}

function getLabelMap_(allowCached) {
  return readLabels_(allowCached).reduce(function(map, label) {
    map[label.id] = label;
    return map;
  }, Object.create(null));
}

function createUserLabel_(name) {
  try {
    return Gmail.Users.Labels.create({
      name: name,
      labelListVisibility: 'labelShow',
      messageListVisibility: 'show'
    }, 'me');
  } finally {
    invalidateLabels_();
  }
}

function backfillAddressFilter_(direction, address, labelId, archives) {
  var query = buildSearchQuery_(direction, address);
  var ids = [];
  var pageToken;
  do {
    var response = Gmail.Users.Messages.list('me', {
      q: query, maxResults: MAX_BACKFILL_MESSAGES_ - ids.length,
      pageToken: pageToken, fields: 'messages/id,nextPageToken'
    });
    ids = uniqueStrings_(ids.concat((response.messages || []).map(function(message) {
      return message.id;
    }))).slice(0, MAX_BACKFILL_MESSAGES_);
    pageToken = response.nextPageToken;
  } while (pageToken && ids.length < MAX_BACKFILL_MESSAGES_);

  if (ids.length) {
    var changes = { ids: ids, addLabelIds: [labelId] };
    if (archives !== false) changes.removeLabelIds = [INBOX_LABEL_ID_];
    Gmail.Users.Messages.batchModify(changes, 'me');
  }
  return ids.length;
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
