"use strict";

// Reads the account's saved custom status / status straight from the gateway
// READY payload. Discord sends settings as a base64 protobuf
// (`user_settings_proto`), with an older plain `user_settings` object as a
// fallback on some accounts. Everything here is best-effort: on any parsing
// problem we return null and the caller just shows "online" with no custom status.

function readVarint(buf, pos) {
  let shift = 0n;
  let result = 0n;
  while (pos < buf.length) {
    const b = buf[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) break;
    shift += 7n;
  }
  return [result, pos];
}

// Parse a protobuf message into { fieldNumber: [ {varint|bytes}, ... ] }
function parseMessage(buf) {
  const fields = {};
  let pos = 0;
  while (pos < buf.length) {
    let tag;
    [tag, pos] = readVarint(buf, pos);
    const tagN = Number(tag);
    const field = tagN >>> 3;
    const wire = tagN & 7;
    let val;
    if (wire === 0) {
      let v;
      [v, pos] = readVarint(buf, pos);
      val = { varint: v };
    } else if (wire === 2) {
      let len;
      [len, pos] = readVarint(buf, pos);
      const l = Number(len);
      val = { bytes: buf.subarray(pos, pos + l) };
      pos += l;
    } else if (wire === 5) {
      val = { bytes: buf.subarray(pos, pos + 4) };
      pos += 4;
    } else if (wire === 1) {
      val = { bytes: buf.subarray(pos, pos + 8) };
      pos += 8;
    } else {
      break; // unknown wire type — stop parsing this message
    }
    (fields[field] || (fields[field] = [])).push(val);
  }
  return fields;
}

function firstBytes(fields, num) {
  return fields[num] && fields[num][0] ? fields[num][0].bytes : null;
}
function firstVarint(fields, num) {
  return fields[num] && fields[num][0] ? fields[num][0].varint : null;
}

// PreloadedUserSettings.status (field 11) -> StatusSettings
//   StatusSettings.status (field 1, StringValue)
//   StatusSettings.custom_status (field 2, CustomStatus)
//     CustomStatus.text (1), emoji_id (2), emoji_name (3)
function parseProto(base64) {
  try {
    const buf = Buffer.from(base64, "base64");
    const root = parseMessage(buf);
    const statusBytes = firstBytes(root, 11);
    if (!statusBytes) return { custom: null, status: null };
    const statusMsg = parseMessage(statusBytes);

    let status = null;
    const wrapper = firstBytes(statusMsg, 1); // google.protobuf.StringValue
    if (wrapper) {
      const sv = parseMessage(wrapper);
      const s = firstBytes(sv, 1);
      if (s) status = s.toString("utf8");
    }

    let custom = null;
    const customBytes = firstBytes(statusMsg, 2);
    if (customBytes) {
      const cs = parseMessage(customBytes);
      const textB = firstBytes(cs, 1);
      const emojiNameB = firstBytes(cs, 3);
      const emojiIdV = firstVarint(cs, 2);
      const text = textB ? textB.toString("utf8") : "";
      const emojiName = emojiNameB ? emojiNameB.toString("utf8") : "";
      const emojiId = emojiIdV ? emojiIdV.toString() : null;
      if (text || emojiName || emojiId) {
        let emoji = null;
        if (emojiId) emoji = { name: emojiName || null, id: emojiId, animated: false };
        else if (emojiName) emoji = { name: emojiName };
        custom = { text: text || null, emoji };
      }
    }
    return { custom, status };
  } catch {
    return { custom: null, status: null };
  }
}

function parseLegacy(userSettings) {
  if (!userSettings) return { custom: null, status: null };
  let custom = null;
  const c = userSettings.custom_status;
  if (c && (c.text || c.emoji_name || c.emoji_id)) {
    let emoji = null;
    if (c.emoji_id) emoji = { name: c.emoji_name || null, id: String(c.emoji_id), animated: false };
    else if (c.emoji_name) emoji = { name: c.emoji_name };
    custom = { text: c.text || null, emoji };
  }
  return { custom, status: userSettings.status || null };
}

/** Pull { custom, status } out of a gateway READY dispatch payload. */
function extractFromReady(d) {
  let result = { custom: null, status: null };
  if (d && d.user_settings_proto) {
    result = parseProto(d.user_settings_proto);
  }
  if ((!result.custom || !result.status) && d && d.user_settings) {
    const legacy = parseLegacy(d.user_settings);
    if (!result.custom) result.custom = legacy.custom;
    if (!result.status) result.status = legacy.status;
  }
  return result;
}

module.exports = { extractFromReady, parseProto, parseLegacy };
