function parseEmailAddresses_(value) {
  if (!value) {
    return [];
  }

  var seen = {};
  return String(value)
    .split(',')
    .map(function(part) {
      var angleMatch = part.match(/<([^>]+)>/);
      var candidate = angleMatch ? angleMatch[1] : part;
      var emailMatch = candidate.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
      return emailMatch ? emailMatch[0].toLowerCase() : '';
    })
    .filter(function(address) {
      if (!address || seen[address]) {
        return false;
      }
      seen[address] = true;
      return true;
    });
}

function buildSearchQuery_(direction, address) {
  var normalized = String(address || '').trim().toLowerCase();
  return (direction === 'to' ? 'to:' : 'from:') + normalized;
}

function summarizeFilter_(filter, labelMap) {
  var criteria = filter.criteria || {};
  var action = filter.action || {};
  var addLabelIds = action.addLabelIds || [];
  var removeLabelIds = action.removeLabelIds || [];
  var direction = criteria.from ? 'from' : 'to';
  var address = criteria.from || criteria.to || '';
  var labelDetails = addLabelIds.map(function(labelId) {
    return normalizeLabelDetail_(labelId, labelMap[labelId]);
  });
  var labels = labelDetails.map(function(label) {
    return label.name;
  });

  return {
    id: filter.id,
    direction: direction,
    address: address,
    labelIds: addLabelIds,
    labelDetails: labelDetails,
    labels: labels,
    archives: removeLabelIds.indexOf(INBOX_LABEL_ID_) !== -1
  };
}

function normalizeLabelDetail_(labelId, labelValue) {
  if (labelValue && typeof labelValue === 'object') {
    return {
      id: labelValue.id || labelId,
      name: labelValue.name || labelId,
      color: normalizeLabelColor_(labelValue.color)
    };
  }

  return {
    id: labelId,
    name: labelValue || labelId,
    color: normalizeLabelColor_(null)
  };
}

function normalizeLabelColor_(color) {
  return {
    backgroundColor: color && color.backgroundColor ? color.backgroundColor : '#f1f3f4',
    textColor: color && color.textColor ? color.textColor : '#3c4043'
  };
}

function summarizeFiltersForDashboard_(filter, labelMap) {
  var criteria = filter.criteria || {};
  var queryMatches = criteria.query ? parseAddressQuery_(criteria.query) : [];

  if (queryMatches.length) {
    return queryMatches.map(function(match) {
      var copy = JSON.parse(JSON.stringify(filter));
      copy.criteria = {};
      copy.criteria[match.direction] = match.address;
      return summarizeFilter_(copy, labelMap);
    });
  }

  if (criteria.from || criteria.to) {
    return parseCriterionAddresses_(criteria.from, 'from')
      .concat(parseCriterionAddresses_(criteria.to, 'to'))
      .map(function(match) {
        var copy = JSON.parse(JSON.stringify(filter));
        copy.criteria = {};
        copy.criteria[match.direction] = match.address;
        return summarizeFilter_(copy, labelMap);
      });
  }

  return [];
}

function parseAddressQuery_(query) {
  var matches = [];
  var text = String(query || '').toLowerCase();
  var regex = /\b(from|to):([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/g;
  var match;

  while ((match = regex.exec(text)) !== null) {
    matches.push({
      direction: match[1],
      address: match[2]
    });
  }

  return matches;
}

function parseCriterionAddresses_(value, direction) {
  if (!value) {
    return [];
  }

  var addresses = parseLooseEmailList_(value);
  return addresses.map(function(address) {
    return {
      direction: direction,
      address: address
    };
  });
}

function parseLooseEmailList_(value) {
  var seen = {};
  var matches = String(value || '').toLowerCase().match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/g) || [];
  return matches.filter(function(address) {
    if (seen[address]) {
      return false;
    }
    seen[address] = true;
    return true;
  });
}

function groupAddressFilters_(filters) {
  var groupsByKey = {};
  var groups = [];

  filters.forEach(function(filter) {
    var labels = filter.labels && filter.labels.length ? filter.labels : ['No label'];
    labels.forEach(function(label) {
      var labelDetail = findFilterLabelDetail_(filter, label);
      var key = buildDashboardGroupKey_(label, filter.archives);
      if (!groupsByKey[key]) {
        groupsByKey[key] = {
          key: key,
          label: label,
          labelId: filter.labelIds && filter.labelIds.length ? filter.labelIds[0] : '',
          labelColor: labelDetail.color,
          archives: filter.archives,
          from: [],
          to: [],
          fromSeen: {},
          toSeen: {}
        };
        groups.push(groupsByKey[key]);
      }

      var direction = filter.direction === 'to' ? 'to' : 'from';
      var seenKey = direction + 'Seen';
      if (filter.address && !groupsByKey[key][seenKey][filter.address]) {
        groupsByKey[key][seenKey][filter.address] = true;
        groupsByKey[key][direction].push(filter.address);
      }
    });
  });

  groups.forEach(function(group) {
    delete group.fromSeen;
    delete group.toSeen;
  });

  return groups;
}

function findFilterLabelDetail_(filter, labelName) {
  var details = filter.labelDetails || [];
  for (var i = 0; i < details.length; i += 1) {
    if (details[i].name === labelName) {
      return details[i];
    }
  }

  return {
    id: filter.labelIds && filter.labelIds.length ? filter.labelIds[0] : '',
    name: labelName,
    color: normalizeLabelColor_(null)
  };
}

function buildDashboardGroupKey_(label, archives) {
  return String(label || 'No label') + '::' + (archives ? 'archive' : 'inbox');
}

function buildMergedFilterQuery_(direction, addresses) {
  var unique = uniqueAddresses_(addresses);

  return unique.join(' OR ');
}

function uniqueAddresses_(addresses) {
  var unique = [];
  var seen = {};

  (addresses || []).forEach(function(address) {
    var normalized = String(address || '').trim().toLowerCase();
    if (normalized && !seen[normalized]) {
      seen[normalized] = true;
      unique.push(normalized);
    }
  });

  return unique;
}

function buildMergeableFilterEntry_(filter) {
  var criteria = filter.criteria || {};
  var action = filter.action || {};
  var addLabelIds = action.addLabelIds || [];
  var removeLabelIds = action.removeLabelIds || [];
  var criteriaKeys = Object.keys(criteria).filter(function(key) {
    return criteria[key] !== null && criteria[key] !== undefined && criteria[key] !== '';
  });
  var actionKeys = Object.keys(action).filter(function(key) {
    return action[key] !== null && action[key] !== undefined && action[key] !== '';
  });

  if (addLabelIds.length !== 1 || !addLabelIds[0] || isSystemLabelIdForHelpers_(addLabelIds[0])) {
    return null;
  }

  if (actionKeys.some(function(key) {
    return key !== 'addLabelIds' && key !== 'removeLabelIds';
  })) {
    return null;
  }

  if (removeLabelIds.some(function(labelId) {
    return labelId !== INBOX_LABEL_ID_;
  })) {
    return null;
  }

  if (criteriaKeys.length !== 1) {
    return null;
  }

  var matches = [];
  if (criteria.from) {
    matches = parseCriterionAddresses_(criteria.from, 'from');
  } else if (criteria.to) {
    matches = parseCriterionAddresses_(criteria.to, 'to');
  } else if (criteria.query) {
    matches = parseAddressQuery_(criteria.query);
  } else {
    return null;
  }

  if (!matches.length) {
    return null;
  }

  var direction = matches[0].direction;
  if (matches.some(function(match) {
    return match.direction !== direction;
  })) {
    return null;
  }

  return {
    id: filter.id,
    direction: direction,
    labelId: addLabelIds[0],
    archives: removeLabelIds.indexOf(INBOX_LABEL_ID_) !== -1,
    addresses: uniqueAddresses_(matches.map(function(match) {
      return match.address;
    }))
  };
}

function filterCoversAddressSet_(filter, direction, labelId, archives, addresses) {
  var entry = buildMergeableFilterEntry_(filter);
  if (!entry) {
    return false;
  }

  if (entry.direction !== direction || entry.labelId !== labelId || entry.archives !== archives) {
    return false;
  }

  return sameAddressSet_(entry.addresses, addresses);
}

function sameAddressSet_(left, right) {
  var leftUnique = uniqueAddresses_(left).sort();
  var rightUnique = uniqueAddresses_(right).sort();

  if (leftUnique.length !== rightUnique.length) {
    return false;
  }

  for (var i = 0; i < leftUnique.length; i += 1) {
    if (leftUnique[i] !== rightUnique[i]) {
      return false;
    }
  }

  return true;
}

function groupMergeableFilterEntries_(entries) {
  var groupsByKey = {};
  var groups = [];

  entries.forEach(function(entry) {
    var key = [entry.labelId, entry.direction, entry.archives ? 'archive' : 'inbox'].join('::');
    if (!groupsByKey[key]) {
      groupsByKey[key] = {
        key: key,
        labelId: entry.labelId,
        direction: entry.direction,
        archives: entry.archives,
        addresses: [],
        addressSeen: {},
        filterIds: []
      };
      groups.push(groupsByKey[key]);
    }

    entry.addresses.forEach(function(address) {
      if (!groupsByKey[key].addressSeen[address]) {
        groupsByKey[key].addressSeen[address] = true;
        groupsByKey[key].addresses.push(address);
      }
    });
    groupsByKey[key].filterIds.push(entry.id);
  });

  groups.forEach(function(group) {
    delete group.addressSeen;
    group.filterIds = uniqueStrings_(group.filterIds);
  });

  return groups.filter(function(group) {
    return group.addresses.length > 1 && group.filterIds.length > 0;
  });
}

function isSystemLabelIdForHelpers_(labelId) {
  return ['INBOX', 'SPAM', 'TRASH', 'UNREAD', 'STARRED', 'IMPORTANT', 'SENT', 'DRAFT', 'CATEGORY_PERSONAL', 'CATEGORY_SOCIAL', 'CATEGORY_PROMOTIONS', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS'].indexOf(labelId) !== -1;
}

function uniqueStrings_(values) {
  var unique = [];
  var seen = {};

  (values || []).forEach(function(value) {
    var normalized = String(value || '');
    if (normalized && !seen[normalized]) {
      seen[normalized] = true;
      unique.push(normalized);
    }
  });

  return unique;
}

function normalizeFilterRequest_(form, params) {
  var direction = form.direction || params.direction || 'from';
  var selectedAddress = form.address || params.address || '';
  var manualAddress = form.manualAddress || '';
  var existingLabelId = form.labelId || '';
  var newLabelName = String(form.newLabelName || '').trim();

  return {
    direction: direction === 'to' ? 'to' : 'from',
    address: String(manualAddress || selectedAddress).trim().toLowerCase(),
    existingLabelId: existingLabelId,
    newLabelName: newLabelName,
    applyExisting: form.applyExisting === 'true'
  };
}

if (typeof module !== 'undefined') {
  module.exports = {
    parseEmailAddresses_: parseEmailAddresses_,
    buildSearchQuery_: buildSearchQuery_,
    summarizeFilter_: summarizeFilter_,
    normalizeLabelColor_: normalizeLabelColor_,
    summarizeFiltersForDashboard_: summarizeFiltersForDashboard_,
    parseAddressQuery_: parseAddressQuery_,
    parseCriterionAddresses_: parseCriterionAddresses_,
    groupAddressFilters_: groupAddressFilters_,
    buildDashboardGroupKey_: buildDashboardGroupKey_,
    buildMergedFilterQuery_: buildMergedFilterQuery_,
    buildMergeableFilterEntry_: buildMergeableFilterEntry_,
    groupMergeableFilterEntries_: groupMergeableFilterEntries_,
    filterCoversAddressSet_: filterCoversAddressSet_,
    sameAddressSet_: sameAddressSet_,
    normalizeFilterRequest_: normalizeFilterRequest_,
    INBOX_LABEL_ID_: 'INBOX'
  };
}
