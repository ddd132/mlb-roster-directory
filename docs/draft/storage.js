const DB_NAME = "mlb-directory-draft-game";
let database;

function open() {
  database ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore("saves", { keyPath: "id" });
      db.createObjectStore("pools", { keyPath: "key" });
      db.createObjectStore("games");
      db.createObjectStore("analyses");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error("存檔正在由其他分頁使用"));
  });
  return database;
}

async function read(store, key) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const object = db.transaction(store, "readonly").objectStore(store);
    const req = key == null ? object.getAll() : object.get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function listSaves() {
  return (await read("saves")).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
export const loadSave = id => read("saves", id);
export const loadPool = key => read("pools", key);
export const loadAnalysis = (id, number) => read("analyses", [id, number]);

export async function deleteSave(id, expectedRevision) {
  const db = await open();
  const keys = IDBKeyRange.bound([id], [id, []], false, true);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["saves", "games", "analyses", "pools"], "readwrite");
    const saves = tx.objectStore("saves");
    let conflict;
    const lookup = saves.get(id);
    lookup.onsuccess = () => {
      const save = lookup.result;
      if (save && save.rev !== expectedRevision) {
        conflict = new Error("這份存檔已在其他分頁更新。請核對最新進度後再刪除。");
        tx.abort();
        return;
      }
      saves.delete(id);
      tx.objectStore("games").delete(keys);
      tx.objectStore("analyses").delete(keys);
      if (save?.poolKey == null) return;
      const remaining = saves.openCursor();
      remaining.onsuccess = () => {
        const cursor = remaining.result;
        if (!cursor) tx.objectStore("pools").delete(save.poolKey);
        else if (cursor.value.poolKey !== save.poolKey) cursor.continue();
      };
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(conflict ?? tx.error ?? new Error("無法刪除這份存檔"));
  });
}

async function encode(game) {
  const content = JSON.stringify(game);
  if (!globalThis.CompressionStream) return { content };
  const blob = new Blob([content]).stream().pipeThrough(new CompressionStream("gzip"));
  return { gzip: await new Response(blob).arrayBuffer() };
}

export async function loadGame(id, number) {
  const item = await read("games", [id, number]);
  if (!item) throw new Error("找不到這場比賽的紀錄");
  if (item.content) return JSON.parse(item.content);
  const stream = new Blob([item.gzip]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}

export async function saveAnalysis(id, number, analysis) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["saves", "analyses"], "readwrite");
    let missing;
    const present = tx.objectStore("saves").getKey(id);
    present.onsuccess = () => {
      if (present.result == null) {
        missing = new Error("這份存檔已刪除。請回到遊戲首頁。");
        tx.abort();
      } else tx.objectStore("analyses").put(analysis, [id, number]);
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(missing ?? tx.error ?? new Error("無法儲存這份分析"));
  });
}

export async function writeSave(save, { pool, game } = {}) {
  const db = await open();
  const encoded = game ? await encode(game) : null;
  const stores = ["saves", ...(pool ? ["pools"] : []), ...(encoded ? ["games"] : [])];
  const updated = { ...save, rev: (save.rev ?? 0) + 1, updatedAt: new Date().toISOString() };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    const saves = tx.objectStore("saves");
    let conflict;
    const existing = saves.get(save.id);
    existing.onsuccess = () => {
      const previous = existing.result;
      const played = (previous?.played.length ?? 0) + (previous?.league?.postGames.length ?? 0);
      if ((previous?.rev ?? 0) !== (save.rev ?? 0)
          || (game && played + 1 !== game.number)) {
        conflict = new Error("另一個分頁已更新這個存檔。請回到首頁繼續最新進度。");
        tx.abort();
        return;
      }
      if (pool) tx.objectStore("pools").put(pool);
      if (encoded) tx.objectStore("games").add(encoded, [save.id, game.number]);
      saves.put(updated);
    };
    tx.oncomplete = () => resolve(updated);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(conflict ?? tx.error ?? new Error("未能儲存遊戲進度"));
  });
}
