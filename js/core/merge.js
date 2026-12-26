// Merging data saved on two devices. Pure functions.

// Card maps {key: card}: the card reviewed last wins.
export function mergeCards(a, b) {
  const out = Object.assign({}, a);
  let changed = false;
  for (const k in b) {
    const x = out[k], y = b[k];
    if (!x || (y && (y.last || 0) > (x.last || 0))) { out[k] = y; changed = changed || !x || x !== y; }
  }
  return { out, changed };
}

// Records with a time stamp `t` ({id: {..., t}}): newest wins, deletions kept as {del:1, t}.
export function mergeStamped(a, b) {
  const out = Object.assign({}, a);
  let changed = false;
  for (const k in b) {
    if (!out[k] || (b[k] && (b[k].t || 0) > (out[k].t || 0))) { out[k] = b[k]; changed = true; }
  }
  return { out, changed };
}

// Book notes {ch: {i: {n, t, h: {id: highlight}}}}.
export function mergeNotes(a, b) {
  const out = { ch: Object.assign({}, a && a.ch) };
  let changed = false;
  const bc = (b && b.ch) || {};
  for (const i in bc) {
    const x = out.ch[i] || { n: '', t: 0, h: {} };
    const y = bc[i];
    const note = (y.t || 0) > (x.t || 0) ? { n: y.n || '', t: y.t } : { n: x.n || '', t: x.t || 0 };
    const h = mergeStamped(x.h || {}, y.h || {});
    if (note.t !== (x.t || 0) || h.changed || !out.ch[i]) changed = true;
    out.ch[i] = Object.assign({}, note, { h: h.out });
  }
  return { out, changed };
}

// Logs saved per device: {deviceId: {day: stats}}. Each device writes only its own part.
export function mergeLogs(local, remote, self) {
  const out = Object.assign({}, remote, { [self]: (local && local[self]) || (remote && remote[self]) || {} });
  return out;
}

// One day map summed over devices.
export function sumLogs(byDevice) {
  const out = {};
  for (const dev in byDevice) {
    for (const day in byDevice[dev]) {
      const s = byDevice[dev][day];
      const o = out[day] || (out[day] = {});
      for (const f in s) o[f] = (o[f] || 0) + (s[f] || 0);
    }
  }
  return out;
}
