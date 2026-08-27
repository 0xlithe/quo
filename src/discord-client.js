"use strict";

/**
 * Shared Discord web-client fingerprint for gateway IDENTIFY and REST.
 * An old build number is a common reason Discord CAPTCHA-gates invite joins
 * with "You need to update your app to join this server."
 */
const CHROME_VERSION = "139.0.0.0";
const CLIENT_BUILD_NUMBER = 560000;
const USER_AGENT =
  `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${CHROME_VERSION} Safari/537.36`;

function getClientProperties() {
  return {
    os: "Windows",
    browser: "Chrome",
    device: "",
    system_locale: "en-US",
    browser_user_agent: USER_AGENT,
    browser_version: CHROME_VERSION,
    os_version: "10",
    referrer: "",
    referring_domain: "",
    referrer_current: "",
    referring_domain_current: "",
    release_channel: "stable",
    client_build_number: CLIENT_BUILD_NUMBER,
    client_event_source: null,
  };
}

function getIdentifyProperties() {
  const props = getClientProperties();
  return {
    os: props.os,
    browser: props.browser,
    device: props.device,
    system_locale: props.system_locale,
    browser_user_agent: props.browser_user_agent,
    browser_version: props.browser_version,
    os_version: props.os_version,
    referrer: props.referrer,
    referring_domain: props.referring_domain,
    release_channel: props.release_channel,
    client_build_number: props.client_build_number,
  };
}

module.exports = {
  CHROME_VERSION,
  CLIENT_BUILD_NUMBER,
  USER_AGENT,
  getClientProperties,
  getIdentifyProperties,
};
