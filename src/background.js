import { syncUserScripts } from './utils/userScripts.js';
import { runScriptStorageOperation } from './utils/storage.js';
import { runScriptFetch } from './utils/fetch.js';
import { installStoreScript, checkStoreUpdates } from './utils/store.js';

let syncQueue = Promise.resolve();
const safelySync = async options => {
  try {
    return await syncUserScripts(options);
  } catch (error) {
    console.error('[OpenScript] sync failed:', error);
    return { success: false, errors: [error.message], warnings: [] };
  }
};
const queueSync = options => syncQueue = syncQueue.then(
  () => safelySync(options), () => safelySync(options),
);

chrome.runtime.onInstalled.addListener(() => {
  queueSync();
});

chrome.runtime.onStartup.addListener(() => {
  queueSync();
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'SYNC_SCRIPTS') {
    queueSync({ refreshRequires: !!msg.refreshRequires }).then(sendResponse);
    return true;
  }
  if (msg.type === 'STORE_INSTALL') {
    installStoreScript(msg.entry, msg)
      .then(() => queueSync())
      .then(sync => sendResponse({ ok: true, sync }))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (msg.type === 'STORE_CHECK') {
    checkStore().then(sendResponse);
    return true;
  }
});

// Firefox forgets alarms when it closes, so make sure one exists every time the worker starts
const STORE_ALARM = 'store-updates';
const checkStore = async () => {
  try {
    if (await checkStoreUpdates()) await queueSync();
    return { ok: true };
  } catch (error) {
    console.warn('[OpenScript] store check failed:', error);
    return { ok: false, error: error.message };
  }
};
chrome.alarms.onAlarm.addListener(({ name }) => name === STORE_ALARM && checkStore());
chrome.alarms.get(STORE_ALARM).then(alarm =>
  alarm || chrome.alarms.create(STORE_ALARM, { delayInMinutes: 1, periodInMinutes: 360 }));

const onUserScriptMessage = (msg, sender, sendResponse) => {
  if (msg?.type === 'OPEN_SCRIPT_STORAGE') {
    runScriptStorageOperation(msg.token, msg.operation, msg.key, msg.value)
      .then(result => sendResponse({ ok: true, ...result }))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
  if (msg?.type === 'OPEN_SCRIPT_FETCH') {
    runScriptFetch(msg.url, msg.options)
      .then(result => sendResponse({ ok: true, ...result }))
      .catch(error => sendResponse({ ok: false, error: error.message }));
    return true;
  }
};

// Firefox only exposes this event once the optional userScripts permission is granted
const listen = () => chrome.runtime.onUserScriptMessage?.addListener(onUserScriptMessage);
listen();
chrome.permissions.onAdded.addListener(({ permissions }) => {
  if (!permissions?.includes('userScripts')) return;
  listen();
  queueSync();
});
