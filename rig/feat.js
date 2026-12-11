ObjC.import('Cocoa'); ObjC.import('WebKit');
const out = [];
const all = $.WKPreferences._features;
out.push('count ' + all.count);
for (let i = 0; i < all.count; i++) {
  const f = all.objectAtIndex(i);
  let k1 = '?', k2 = '?';
  try { k1 = f.key.js; } catch (e) { k1 = 'ERR ' + e; }
  try { k2 = f.valueForKey('key').js; } catch (e) { k2 = 'ERR ' + e; }
  if (i < 3 || /Insecure/.test(k1 + k2)) out.push(i + ' key=' + k1 + ' kvc=' + k2 + ' typeof=' + typeof f.key);
}
const c = $.WKWebViewConfiguration.alloc.init, p = c.preferences;
for (let i = 0; i < all.count; i++) { const f = all.objectAtIndex(i); const k = f.valueForKey('key').js; if (k === 'AllowRunningOfInsecureContent') { out.push('before ' + p._isEnabledForFeature(f)); p._setEnabledForFeature(true, f); out.push('after ' + p._isEnabledForFeature(f)); } }
out.join('\n');
