// App version. Bump this on EVERY deploy that changes any app-shell file:
// the service worker derives its cache name from it (sw.js importScripts
// this file), so a new value makes installed copies download the new shell.
// Format: YYYY.MM.DD-N (N = deploy number that day). Works in the page
// (window) and the service worker (self).
self.APP_VERSION = '2026.12.05-10';
