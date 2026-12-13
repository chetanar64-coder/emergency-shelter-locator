/* =========================================================
   Offline Data Caching & Sync Queue Helper (IndexedDB + localStorage fallback)
   ========================================================= */

(function (global) {
  "use strict";

  const DB_NAME = "EmergencyShelterOfflineDB";
  const DB_VERSION = 1;
  const STORE_CACHE = "apiCache";
  const STORE_QUEUE = "syncQueue";
  const LS_CACHE_PREFIX = "shelter_cache_";
  const LS_QUEUE_KEY = "shelter_sync_queue";

  let dbPromise = null;
  let isSyncing = false;

  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in global)) {
        reject(new Error("IndexedDB not supported"));
        return;
      }
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (event) => {
        const db = event.target.result;
        if (!db.objectStoreNames.contains(STORE_CACHE)) {
          db.createObjectStore(STORE_CACHE, { keyPath: "url" });
        }
        if (!db.objectStoreNames.contains(STORE_QUEUE)) {
          db.createObjectStore(STORE_QUEUE, { keyPath: "id", autoIncrement: true });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
    });
    return dbPromise;
  }

  async function setCachedResponse(url, data) {
    const record = { url, data, updatedAt: Date.now() };
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_CACHE, "readwrite");
        tx.objectStore(STORE_CACHE).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {
      try {
        localStorage.setItem(LS_CACHE_PREFIX + url, JSON.stringify(record));
      } catch (_lsErr) {}
    }
  }

  async function getCachedResponse(url) {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_CACHE, "readonly");
        const req = tx.objectStore(STORE_CACHE).get(url);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      try {
        const raw = localStorage.getItem(LS_CACHE_PREFIX + url);
        return raw ? JSON.parse(raw) : null;
      } catch (_lsErr) {
        return null;
      }
    }
  }

  async function enqueueRequest(item) {
    const record = {
      url: item.url,
      method: item.method || "POST",
      headers: item.headers || { "Content-Type": "application/json" },
      body: item.body || null,
      label: item.label || "Offline action",
      clientId: item.clientId || null,
      createdAt: Date.now()
    };

    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, "readwrite");
        tx.objectStore(STORE_QUEUE).add(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {
      try {
        const list = JSON.parse(localStorage.getItem(LS_QUEUE_KEY) || "[]");
        record.id = Date.now() + Math.random();
        list.push(record);
        localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(list));
      } catch (_lsErr) {}
    }

    const queue = await getQueuedRequests();
    updateNetworkStatusUI();
    return queue.length;
  }

  async function getQueuedRequests() {
    try {
      const db = await openDB();
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, "readonly");
        const req = tx.objectStore(STORE_QUEUE).getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
    } catch (_) {
      try {
        return JSON.parse(localStorage.getItem(LS_QUEUE_KEY) || "[]");
      } catch (_lsErr) {
        return [];
      }
    }
  }

  async function removeQueuedRequest(id) {
    try {
      const db = await openDB();
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_QUEUE, "readwrite");
        tx.objectStore(STORE_QUEUE).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } catch (_) {
      try {
        const list = JSON.parse(localStorage.getItem(LS_QUEUE_KEY) || "[]");
        const filtered = list.filter((item) => item.id !== id);
        localStorage.setItem(LS_QUEUE_KEY, JSON.stringify(filtered));
      } catch (_lsErr) {}
    }
  }

  /**
   * Network-First GET helper:
   * - Fetches from FastAPI and saves JSON response to IndexedDB.
   * - Falls back to IndexedDB cached data when offline or unreachable.
   */
  async function fetchJson(url, options) {
    try {
      const res = await fetch(url, options);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = await res.json();
      await setCachedResponse(url, data);
      return { data, fromCache: false, status: res.status };
    } catch (err) {
      const cached = await getCachedResponse(url);
      if (cached && cached.data !== undefined) {
        return {
          data: cached.data,
          fromCache: true,
          cachedAt: cached.updatedAt
        };
      }
      throw err;
    }
  }

  /**
   * Offline-capable POST/PUT/PATCH/DELETE helper:
   * - Sends immediately when online.
   * - If navigator.onLine is false or network fails, stores payload in syncQueue.
   */
  async function mutateJson(url, options = {}, metaLabel = "Pending update", clientId = null) {
    const method = (options.method || "POST").toUpperCase();
    const headers = options.headers || { "Content-Type": "application/json" };
    const body = options.body || null;

    if (!navigator.onLine) {
      const queueSize = await enqueueRequest({ url, method, headers, body, label: metaLabel, clientId });
      return { queued: true, offline: true, ok: false, queueSize };
    }

    try {
      const res = await fetch(url, { method, headers, body });
      let data = null;
      try {
        data = await res.json();
      } catch (_) {}
      return { queued: false, offline: false, ok: res.ok, status: res.status, data };
    } catch (_networkErr) {
      const queueSize = await enqueueRequest({ url, method, headers, body, label: metaLabel, clientId });
      return { queued: true, offline: true, ok: false, queueSize };
    }
  }

  const OFFLINE_BOOKINGS_KEY = "offline_bookings_list";
  const SYNC_CHANNEL_NAME = "emergency_shelter_sync";
  const syncChannel = ("BroadcastChannel" in global)
    ? new BroadcastChannel(SYNC_CHANNEL_NAME)
    : null;

  function notifyAllTabs(detail) {
    global.dispatchEvent(new CustomEvent("offline-sync-complete", { detail }));
    if (syncChannel) {
      try {
        syncChannel.postMessage({ type: "offline-sync-complete", detail });
      } catch (_) {}
    }
  }

  if (syncChannel) {
    syncChannel.onmessage = (event) => {
      if (event.data && event.data.type === "offline-sync-complete") {
        updateNetworkStatusUI();
        global.dispatchEvent(
          new CustomEvent("offline-sync-complete", { detail: event.data.detail })
        );
      }
    };
  }

  /**
   * Replays all queued mutations in FIFO order once connectivity is restored.
   * Protected by Web Locks API so two open tabs (e.g. index.html + admin.html)
   * can NEVER replay the same reservation twice!
   */
  async function runReplayLocked() {
    if (isSyncing || !navigator.onLine) return { syncedCount: 0, remainingCount: 0 };
    isSyncing = true;
    let syncedCount = 0;

    try {
      const queue = await getQueuedRequests();
      for (const item of queue) {
        try {
          const res = await fetch(item.url, {
            method: item.method,
            headers: item.headers,
            body: item.body
          });
          // Remove from queue if accepted or if server rejected with a non-retryable 4xx
          if (res.ok || (res.status >= 400 && res.status < 500)) {
            let resData = null;
            try {
              resData = await res.json();
            } catch (_) {}
            await removeQueuedRequest(item.id);
            if (res.ok) {
              syncedCount++;
              if (item.clientId) {
                markMyBookingSynced(item.clientId, resData || {});
              }
            } else if (item.clientId) {
              markMyBookingFailed(
                item.clientId,
                (resData && resData.detail) || `Rejected (HTTP ${res.status})`
              );
            }
          }
        } catch (_err) {
          // Stop replaying if network drops again
          break;
        }
      }

      const remaining = await getQueuedRequests();
      updateNetworkStatusUI();

      if (syncedCount > 0) {
        await clearOfflineBookings();
        notifyAllTabs({ syncedCount, remainingCount: remaining.length });
      }

      return { syncedCount, remainingCount: remaining.length };
    } finally {
      isSyncing = false;
    }
  }

  async function replaySyncQueue() {
    if (!navigator.onLine) return { syncedCount: 0, remainingCount: 0 };
    if (navigator.locks && navigator.locks.request) {
      return navigator.locks.request("emergency_shelter_sync_queue", runReplayLocked);
    }
    return runReplayLocked();
  }

  async function updateNetworkStatusUI() {
    const badge = document.getElementById("network-status-badge");
    if (!badge) return;

    const online = navigator.onLine;
    let pendingCount = 0;
    try {
      const q = await getQueuedRequests();
      pendingCount = q.length;
    } catch (_) {}

    if (online) {
      badge.className = "network-status-badge online";
      badge.textContent = pendingCount > 0
        ? `Online (Syncing ${pendingCount}...)`
        : "Online";
      badge.title = "Connected — live network mode";
    } else {
      badge.className = "network-status-badge offline";
      badge.textContent = pendingCount > 0
        ? `Offline Mode – Using Cached Data (${pendingCount} queued)`
        : "Offline Mode – Using Cached Data";
      badge.title = "No internet connection — using cached data and queueing updates";
    }
  }

  function initStatusBadge() {
    updateNetworkStatusUI();
    global.addEventListener("online", async () => {
      updateNetworkStatusUI();
      await replaySyncQueue();
    });
    global.addEventListener("offline", () => {
      updateNetworkStatusUI();
    });
    if (navigator.onLine) {
      replaySyncQueue();
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initStatusBadge);
  } else {
    initStatusBadge();
  }

  const MY_BOOKINGS_KEY = "my_shelter_bookings";

  function getMyBookings() {
    try {
      const raw = localStorage.getItem(MY_BOOKINGS_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function setMyBookings(list) {
    try {
      localStorage.setItem(MY_BOOKINGS_KEY, JSON.stringify(list));
    } catch (_) {}
    global.dispatchEvent(new CustomEvent("my-bookings-updated"));
  }

  function saveMyBooking(entry) {
    const list = getMyBookings();
    list.unshift(entry);
    setMyBookings(list);
  }

  function markMyBookingSynced(clientId, serverData) {
    if (!clientId) return;
    const list = getMyBookings();
    let changed = false;
    const updated = list.map((b) => {
      if (b.client_id === clientId) {
        changed = true;
        return {
          ...b,
          sync_status: "SYNCED",
          otp_code: (serverData && serverData.otp_code) || b.otp_code,
          confirmation_id: (serverData && (serverData.confirmation_id || serverData.booking_id)) || b.confirmation_id || null,
          synced_at: new Date().toISOString()
        };
      }
      return b;
    });
    if (changed) setMyBookings(updated);
  }

  function markMyBookingFailed(clientId, errorMsg) {
    if (!clientId) return;
    const list = getMyBookings();
    let changed = false;
    const updated = list.map((b) => {
      if (b.client_id === clientId) {
        changed = true;
        return {
          ...b,
          sync_status: "SYNC_FAILED",
          sync_error: errorMsg || "Sync failed"
        };
      }
      return b;
    });
    if (changed) setMyBookings(updated);
  }

  function clearMyBookings() {
    setMyBookings([]);
  }

  async function saveOfflineBooking(booking) {
    const existing = await getOfflineBookings();
    existing.unshift(booking);
    await setCachedResponse(OFFLINE_BOOKINGS_KEY, existing);
  }

  async function getOfflineBookings() {
    const cached = await getCachedResponse(OFFLINE_BOOKINGS_KEY);
    return cached && Array.isArray(cached.data) ? cached.data : [];
  }

  async function clearOfflineBookings() {
    await setCachedResponse(OFFLINE_BOOKINGS_KEY, []);
  }

  global.OfflineSync = {
    fetchJson,
    mutateJson,
    replaySyncQueue,
    getQueuedRequests,
    updateNetworkStatusUI,
    getCachedResponse,
    setCachedResponse,
    saveOfflineBooking,
    getOfflineBookings,
    clearOfflineBookings,
    getMyBookings,
    saveMyBooking,
    markMyBookingSynced,
    clearMyBookings
  };
})(window);
