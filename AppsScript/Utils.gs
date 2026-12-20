function getActionParams_(e) {
  return (e && e.commonEventObject && e.commonEventObject.parameters) || (e && e.parameters) || {};
}

function getFormInputs_(e) {
  var inputs = e && e.commonEventObject && e.commonEventObject.formInputs
    ? e.commonEventObject.formInputs
    : {};
  var values = {};

  Object.keys(inputs).forEach(function(key) {
    var input = inputs[key];
    if (input.stringInputs && input.stringInputs.value && input.stringInputs.value.length) {
      values[key] = input.stringInputs.value[0];
    }
  });

  return values;
}

function buildErrorResponse_(message) {
  return CardService.newActionResponseBuilder()
    .setNotification(CardService.newNotification().setText(message))
    .build();
}

function getAuthorizationUrl_() {
  try {
    var authInfo = ScriptApp.getAuthorizationInfo(ScriptApp.AuthMode.FULL, REQUIRED_SCOPES_);
    return authInfo.getAuthorizationUrl();
  } catch (err) {
    return '';
  }
}