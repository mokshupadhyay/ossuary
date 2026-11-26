/*
 * The inline script index.html uses to preload PGlite's three files (review fix
 * apps 9). The links are added only when this tab will open the database:
 *   - `skipHash`: a regular expression for hash routes that do not open it at load;
 *   - `lock`: the Web Lock the app holds while its database is open. If another tab
 *     holds it, this tab shows the "open in another tab" message and never uses the
 *     files, and Chromium would warn about each unused preload.
 * Without the Web Locks API the links are always added.
 */
export function preloadScript(files: readonly string[], options: { lock: string; skipHash?: string }): string {
  const skip = options.skipHash ? `if (new RegExp(${JSON.stringify(options.skipHash)}).test(location.hash)) return; ` : '';
  return (
    `(function () { ${skip}` +
    `var add = function () { ${JSON.stringify([...files])}.forEach(function (f) { var l = document.createElement('link'); l.rel = 'preload'; l.as = 'fetch'; l.crossOrigin = 'anonymous'; l.href = './' + f; document.head.appendChild(l); }); }; ` +
    `var locks = navigator.locks; if (!locks || typeof locks.query !== 'function') return add(); ` +
    `locks.query().then(function (s) { if (!(s.held || []).some(function (h) { return h.name === ${JSON.stringify(options.lock)}; })) add(); }, add); ` +
    `})();`
  );
}
