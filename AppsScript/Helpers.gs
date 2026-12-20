function parseEmailAddresses_(value) {
  if (!value) {
    return [];
  }

  var seen = Object.create(null);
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
    archives: removeLabelIds.indexOf(INBOX_LABEL_ID_) !== -1,
    neverSpam: removeLabelIds.indexOf(SPAM_LABEL_ID_) !== -1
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

function dashboardMatches_(filter) {
  var criteria = filter.criteria || {};
  var matches = criteria.query ? parseAddressQuery_(criteria.query) : [];
  if (matches.length) return matches;
  if (!criteria.from && !criteria.to) return [];
  return parseCriterionSpecifiers_(criteria.from, 'from')
    .concat(parseCriterionSpecifiers_(criteria.to, 'to'));
}

function summarizeFiltersForDashboard_(filter, labelMap, matches) {
  matches = matches || dashboardMatches_(filter);
  // Label details and actions are shared by every address on this rule.
  var summary = summarizeFilter_(filter, labelMap);
  return matches.map(function(match, index) {
    var row = index ? Object.assign({}, summary) : summary;
    row.direction = match.direction;
    row.address = match.address;
    return row;
  });
}

function parseAddressQuery_(query) {
  var text = stripOuterWrapper_(String(query || '').trim());
  if (!text) {
    return [];
  }

  var wrappedMatch = text.match(/^(from|to):\s*\((.*)\)$/i);
  if (wrappedMatch) {
    return parseCriterionSpecifiers_(wrappedMatch[2], wrappedMatch[1].toLowerCase());
  }

  var legacyMatches = parseLegacyDirectionalQuery_(text);
  if (legacyMatches.length > 1) {
    return legacyMatches;
  }

  var terms = splitOrTerms_(text);
  var matches = [];
  var allDirectional = terms.length > 0;
  terms.forEach(function(term) {
    var directional = term.match(/^(from|to):\s*(.+)$/i);
    if (!directional) {
      allDirectional = false;
      return;
    }
    matches = matches.concat(parseCriterionSpecifiers_(directional[2], directional[1].toLowerCase()));
  });
  if (allDirectional && matches.length) {
    return matches;
  }

  return legacyMatches;
}

function parseLegacyDirectionalQuery_(text) {
  var legacyMatches = [];
  var legacyRegex = /\b(from|to):([a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,})/gi;
  var legacyMatch;
  while ((legacyMatch = legacyRegex.exec(text)) !== null) {
    legacyMatches.push({
      direction: legacyMatch[1].toLowerCase(),
      address: legacyMatch[2]
    });
  }
  return legacyMatches;
}

function parsePureDirectionalQuery_(query) {
  var original = String(query || '').trim();
  var text = stripOuterWrapper_(original);
  var matches = [];
  var wrapped = text.match(/^(from|to):\s*\((.*)\)$/i);
  if (wrapped) {
    matches = parseCriterionSpecifiers_(wrapped[2], wrapped[1].toLowerCase());
  } else {
    var terms = splitOrTerms_(text);
    if (terms.length > 1) {
      for (var i = 0; i < terms.length; i += 1) {
        var directional = terms[i].match(/^(from|to):\s*(.+)$/i);
        if (!directional) {
          return [];
        }
        matches = matches.concat(parseCriterionSpecifiers_(directional[2], directional[1].toLowerCase()));
      }
    } else {
      matches = parseLegacyDirectionalQuery_(text);
      var reconstructed = matches.map(function(match) {
        return match.direction + ':' + match.address;
      }).join(' ');
      // Adjacent search operators imply AND unless enclosed in Gmail's OR braces.
      var braced = original.charAt(0) === '{' && wrapperCoversEntireValue_(original);
      if (reconstructed.toLowerCase() !== text.replace(/\s+/g, ' ').toLowerCase() ||
          (matches.length > 1 && !braced)) {
        return [];
      }
    }
  }
  // This is intentionally narrower than the display parser: never reinterpret
  // extra search operators or nested boolean expressions as address matches.
  return matches.some(function(match) {
    return /[:(){}]|\b(?:AND|NOT)\b|^-/i.test(match.address);
  }) ? [] : matches;
}

function parseCriterionSpecifiers_(value, direction) {
  if (!value) {
    return [];
  }

  var specifiers = parseSpecifierList_(value, direction);
  return specifiers.map(function(specifier) {
    return {
      direction: direction,
      address: specifier
    };
  });
}

function parseSpecifierList_(value, direction) {
  var text = String(value || '').trim();
  var directionPrefix = new RegExp('^' + String(direction || '') + ':\\s*', 'i');
  text = text.replace(directionPrefix, '');
  text = stripOuterWrapper_(text);

  return uniqueAddresses_(splitOrTerms_(text).map(function(term) {
    return stripOuterWrapper_(String(term || '').trim());
  }));
}

function splitOrTerms_(value) {
  var text = String(value || '');
  var terms = [];
  var current = '';
  var quote = '';
  var depth = 0;

  for (var i = 0; i < text.length; i += 1) {
    var char = text.charAt(i);
    if (quote) {
      current += char;
      if (char === quote && text.charAt(i - 1) !== '\\') {
        quote = '';
      }
      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      current += char;
      continue;
    }

    if (char === '(' || char === '{') {
      depth += 1;
      current += char;
      continue;
    }
    if (char === ')' || char === '}') {
      depth = Math.max(0, depth - 1);
      current += char;
      continue;
    }

    if (depth === 0 && text.substr(i).match(/^\s+OR\s+/i)) {
      if (current.trim()) {
        terms.push(current.trim());
      }
      current = '';
      var separator = text.substr(i).match(/^\s+OR\s+/i)[0];
      i += separator.length - 1;
      continue;
    }

    current += char;
  }

  if (current.trim()) {
    terms.push(current.trim());
  }

  return terms;
}

function stripOuterWrapper_(value) {
  var text = String(value || '').trim();
  var pairs = { '(': ')', '{': '}' };

  while (text.length > 1 && pairs[text.charAt(0)] === text.charAt(text.length - 1) && wrapperCoversEntireValue_(text)) {
    text = text.substring(1, text.length - 1).trim();
  }

  return text;
}

function wrapperCoversEntireValue_(value) {
  var open = value.charAt(0);
  var close = open === '(' ? ')' : '}';
  var depth = 0;
  var quote = '';

  for (var i = 0; i < value.length; i += 1) {
    var char = value.charAt(i);
    if (quote) {
      if (char === quote && value.charAt(i - 1) !== '\\') {
        quote = '';
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (char === open) {
      depth += 1;
    } else if (char === close) {
      depth -= 1;
      if (depth === 0 && i < value.length - 1) {
        return false;
      }
    }
  }

  return depth === 0;
}


function groupAddressFilters_(filters) {
  var groupsByKey = Object.create(null);
  var groups = [];

  filters.forEach(function(filter) {
    var labelDetails = filter.labelDetails && filter.labelDetails.length
      ? filter.labelDetails
      : (filter.labels && filter.labels.length
        ? filter.labels.map(function(label) {
          return findFilterLabelDetail_(filter, label);
        })
        : [{ id: '', name: 'No label', color: normalizeLabelColor_(null) }]);
    labelDetails.forEach(function(labelDetail) {
      var label = labelDetail.name;
      var key = [labelDetail.id || label || 'No label', filter.archives ? 'archive' : 'inbox', filter.neverSpam ? 'never-spam' : 'normal-spam'].join('::');
      if (!groupsByKey[key]) {
        groupsByKey[key] = {
          key: key,
          label: label,
          labelId: labelDetail.id || '',
          labelColor: labelDetail.color,
          archives: filter.archives,
          neverSpam: Boolean(filter.neverSpam),
          from: [],
          to: [],
          fromSeen: Object.create(null),
          toSeen: Object.create(null)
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


function buildMergedFilterQuery_(addresses) {
  return uniqueAddresses_(addresses).join(' OR ');
}

function uniqueAddresses_(addresses) {
  var unique = [];
  var seen = Object.create(null);

  (addresses || []).forEach(function(address) {
    var value = String(address || '').trim();
    var normalized = value.toLowerCase().replace(/\s+/g, ' ');
    if (normalized && !seen[normalized]) {
      seen[normalized] = true;
      unique.push(value);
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

  if (addLabelIds.length !== 1 || !addLabelIds[0] || isSystemLabelId_(addLabelIds[0])) {
    return null;
  }

  if (actionKeys.some(function(key) {
    return key !== 'addLabelIds' && key !== 'removeLabelIds';
  })) {
    return null;
  }

  if (removeLabelIds.some(function(labelId) {
    return labelId !== INBOX_LABEL_ID_ && labelId !== SPAM_LABEL_ID_;
  })) {
    return null;
  }

  if (criteriaKeys.length !== 1) {
    return null;
  }

  // Display parsing can strip grouping and change the meaning of a complex rule.
  // Only consolidate plain address fields and unambiguous uppercase OR lists.
  var field = criteria.from || criteria.to || '';
  if (/[(){}:"\\]|(?:^|\s)-/i.test(field) || /(?:^|\s)(?:AND|NOT)(?:\s|$)/i.test(field)) {
    return null;
  }
  var expression = field || criteria.query || '';
  if (expression.split(/\s+/).some(function(term) {
    return term.toUpperCase() === 'OR' && term !== 'OR';
  })) return null;
  var matches = [];
  if (criteria.from) {
    matches = parseCriterionSpecifiers_(criteria.from, 'from');
  } else if (criteria.to) {
    matches = parseCriterionSpecifiers_(criteria.to, 'to');
  } else if (criteria.query) {
    matches = parsePureDirectionalQuery_(criteria.query);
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
    neverSpam: removeLabelIds.indexOf(SPAM_LABEL_ID_) !== -1,
    addresses: uniqueAddresses_(matches.map(function(match) {
      return match.address;
    }))
  };
}

function filterCoversAddressSet_(filter, direction, labelId, archives, neverSpam, addresses) {
  var entry = buildMergeableFilterEntry_(filter);
  if (!entry) {
    return false;
  }

  if (entry.direction !== direction || entry.labelId !== labelId || entry.archives !== archives || entry.neverSpam !== neverSpam) {
    return false;
  }

  return sameAddressSet_(entry.addresses, addresses);
}

function sameAddressSet_(left, right) {
  var leftUnique = uniqueAddresses_(left).map(normalizeSpecifierKey_).sort();
  var rightUnique = uniqueAddresses_(right).map(normalizeSpecifierKey_).sort();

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

function normalizeSpecifierKey_(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function groupMergeableFilterEntries_(entries) {
  var groupsByKey = Object.create(null);
  var groups = [];

  entries.forEach(function(entry) {
    var key = [entry.labelId, entry.direction, entry.archives ? 'archive' : 'inbox', entry.neverSpam ? 'never-spam' : 'normal-spam'].join('::');
    if (!groupsByKey[key]) {
      groupsByKey[key] = {
        key: key,
        labelId: entry.labelId,
        direction: entry.direction,
        archives: entry.archives,
        neverSpam: Boolean(entry.neverSpam),
        addresses: [],
        addressSeen: Object.create(null),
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
    return group.addresses.length > 1 && group.filterIds.length > 1;
  });
}

function isSystemLabelId_(labelId) {
  return ['INBOX', 'SPAM', 'TRASH', 'UNREAD', 'STARRED', 'IMPORTANT', 'SENT', 'DRAFT', 'CATEGORY_PERSONAL', 'CATEGORY_SOCIAL', 'CATEGORY_PROMOTIONS', 'CATEGORY_UPDATES', 'CATEGORY_FORUMS'].indexOf(labelId) !== -1;
}

function uniqueStrings_(values) {
  var unique = [];
  var seen = Object.create(null);

  (values || []).forEach(function(value) {
    var normalized = String(value || '');
    if (normalized && !seen[normalized]) {
      seen[normalized] = true;
      unique.push(normalized);
    }
  });

  return unique;
}

// Unchecked boxes are absent from the event. Never reapply saved defaults on submit.
function filterOptions_(form, fallbackDirection) {
  return {
    direction: (form.direction || fallbackDirection) === 'to' ? 'to' : 'from',
    archives: form.inbox !== 'keep',
    applyExisting: form.applyExisting === 'true',
    neverSpam: form.neverSpam === 'true'
  };
}

function normalizeFilterRequest_(form, params) {
  var request = filterOptions_(form, params.direction);
  request.address = String(form.manualAddress || form.address || params.address || '').trim().toLowerCase();
  request.existingLabelId = form.labelId || '';
  request.newLabelName = String(form.newLabelName || '').trim();
  return request;
}

if (typeof module !== 'undefined') {
  module.exports = {
    parseEmailAddresses_: parseEmailAddresses_,
    buildSearchQuery_: buildSearchQuery_,
    summarizeFilter_: summarizeFilter_,
    normalizeLabelColor_: normalizeLabelColor_,
    summarizeFiltersForDashboard_: summarizeFiltersForDashboard_,
    parseAddressQuery_: parseAddressQuery_,
    parsePureDirectionalQuery_: parsePureDirectionalQuery_,
    parseCriterionSpecifiers_: parseCriterionSpecifiers_,
    parseSpecifierList_: parseSpecifierList_,
    groupAddressFilters_: groupAddressFilters_,
    buildMergedFilterQuery_: buildMergedFilterQuery_,
    buildMergeableFilterEntry_: buildMergeableFilterEntry_,
    groupMergeableFilterEntries_: groupMergeableFilterEntries_,
    filterCoversAddressSet_: filterCoversAddressSet_,
    sameAddressSet_: sameAddressSet_,
    normalizeFilterRequest_: normalizeFilterRequest_,
    INBOX_LABEL_ID_: 'INBOX',
    SPAM_LABEL_ID_: 'SPAM'
  };
}
