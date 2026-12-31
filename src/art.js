const icons = {
  play:'<path d="M6 4.7q0-2 1.9-1l12 7.1q1.8 1.2 0 2.4l-12 7.1q-1.9 1-1.9-1Z" fill="currentColor" stroke="none"/>',
  audio:'<path d="M3 10v4m4.5-9v14M12 2v20m4.5-16v12m4.5-9v6" stroke-width="2.5"/>',
  invite:'<circle cx="9" cy="7" r="3.7"/><path d="M2.5 20v-1.7c0-6 13-6 13 0V20M19 8v6m-3-3h6"/>',
  cursor:'<path d="M4 3 20 11l-7 2.3-3 7.2Z"/>',
  copy:'<rect x="7" y="7" width="14" height="14" rx="3"/><path d="M16 4V3H5a2 2 0 0 0-2 2v11h1"/>',
  x:'<path d="m6 6 12 12M6 18 18 6"/>'
};
export function icon(key) {
  return '<svg aria-hidden="true" viewBox="0 0 24 24" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.85" fill="none">'+icons[key]+'</svg>';
}
