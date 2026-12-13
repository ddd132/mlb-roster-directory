import { arenaResult, MAX_ROSTER_NAME_LENGTH } from "./arena.js";

const DB_NAME = "mlb-directory-draft-game";
let database;

function open() {
  database ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 2);
    req.onupgradeneeded = ({ oldVersion }) => {
      const db = req.result;
      if (!oldVersion) {
        db.createObjectStore("saves", { keyPath: "id" });
        db.createObjectStore("pools", { keyPath: "key" });
        db.createObjectStore("games");
        db.createObjectStore("analyses");
      }
      db.createObjectStore("rosters", { keyPath: "id" }).createIndex("poolKey", "poolKey");
      db.createObjectStore("arenaResults", { keyPath: "id" });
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
export const listRosters = () => read("rosters");
export const listArenaResults = () => read("arenaResults");
const RANKED_RESULT = "ranked-result";
export const loadRankedResult = () => read("analyses", RANKED_RESULT);

export async function saveRankedResult(result) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("analyses", "readwrite");
    tx.objectStore("analyses").put(result, RANKED_RESULT);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error ?? new Error("無法保存排位賽結果"));
  });
}

export const storeRoster = (card, pool) => storeRosters([card], pool);

export async function storeRosters(cards, pool) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["rosters", "pools"], "readwrite");
    const rosters = tx.objectStore("rosters");
    for (const card of cards) rosters.add(card);
    tx.objectStore("pools").put(pool);
    tx.oncomplete = resolve;
    tx.onabort = () => reject(tx.error ?? new Error("無法匯入陣容卡"));
  });
}

export async function renameRoster(id, value) {
  const name = value.trim();
  if (!name || name.length > MAX_ROSTER_NAME_LENGTH) {
    throw new Error("請輸入 1–" + MAX_ROSTER_NAME_LENGTH + " 字的陣容名稱。");
  }
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("rosters", "readwrite");
    // A season can refresh the archived card while another tab changes its name.
    tx.objectStore("rosters").put({ id: [id, "name"], name });
    tx.oncomplete = () => resolve(name);
    tx.onabort = () => reject(tx.error ?? new Error("無法儲存陣容名稱"));
  });
}

export async function deleteSave(id, expectedRevision, rosterId) {
  const db = await open();
  const keys = IDBKeyRange.bound([id], [id, []], false, true);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["saves", "games", "analyses", "pools", "rosters"], "readwrite");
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
      const archive = tx.objectStore("rosters");
      if (save && rosterId && rosterId !== id) {
        // Keep the identity used by older reruns and arena opponents after removing this session.
        const entry = archive.get(id);
        entry.onsuccess = () => archive.put({ ...entry.result, id, rosterId });
      }
      if (save?.poolKey == null) return;
      const card = archive.index("poolKey").getKey(save.poolKey);
      card.onsuccess = () => {
        if (card.result != null) return;
        const remaining = saves.openCursor();
        remaining.onsuccess = () => {
          const cursor = remaining.result;
          if (!cursor) tx.objectStore("pools").delete(save.poolKey);
          else if (cursor.value.poolKey !== save.poolKey) cursor.continue();
        };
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

export const loadGameRecord = (id, number) => read("games", [id, number]);

export function decodeGameRecord(item) {
  if (!item) throw new Error("找不到這場比賽的紀錄");
  if (item.content) return JSON.parse(item.content);
  const stream = new Blob([item.gzip]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).json();
}

export async function loadGame(id, number) {
  return decodeGameRecord(await loadGameRecord(id, number));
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

export async function writeSave(save, { pool, game, rivalGame, cards = [], renameId } = {}) {
  const db = await open();
  const [encoded, rivalEncoded] = await Promise.all([game, rivalGame].map(row => row ? encode(row) : null));
  const updated = { ...save, rev: (save.rev ?? 0) + 1, updatedAt: new Date().toISOString() };
  const result = arenaResult(updated);
  const stores = ["saves", ...(pool ? ["pools"] : []), ...(encoded || rivalEncoded ? ["games"] : []),
    ...(cards.length || renameId ? ["rosters"] : []), ...(result ? ["arenaResults"] : [])];
  return new Promise((resolve, reject) => {
    const tx = db.transaction(stores, "readwrite");
    const saves = tx.objectStore("saves");
    let conflict;
    const existing = saves.get(save.id);
    existing.onsuccess = () => {
      const previous = existing.result;
      const played = (previous?.played.length ?? 0) + (previous?.league?.postGames.length ?? 0);
      const rival = previous?.league?.rival;
      const rivalPlayed = (rival?.played.length ?? 0) + (rival?.postGames.length ?? 0);
      if ((previous?.rev ?? 0) !== (save.rev ?? 0)
          || (game && played + 1 !== game.number) || (rivalGame && rivalPlayed + 1 !== rivalGame.number)) {
        conflict = new Error("另一個分頁已更新這個存檔。請回到首頁繼續最新進度。");
        tx.abort();
        return;
      }
      if (pool) tx.objectStore("pools").put(pool);
      if (encoded) tx.objectStore("games").add(encoded, [save.id, game.number]);
      if (rivalEncoded) tx.objectStore("games").add(rivalEncoded, [save.id, "r" + rivalGame.number]);
      if (renameId) tx.objectStore("rosters").put({ id: [renameId, "name"], name: updated.name });
      for (const card of cards) {
        const archive = tx.objectStore("rosters");
        if (card.id === save.id) archive.put(card);
        else {
          const archived = archive.getKey(card.id);
          archived.onsuccess = () => { if (archived.result == null) archive.add(card); };
        }
      }
      if (result) {
        const results = tx.objectStore("arenaResults"), recorded = results.getKey(result.id);
        recorded.onsuccess = () => { if (recorded.result == null) results.add(result); };
      }
      saves.put(updated);
    };
    tx.oncomplete = () => resolve(updated);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(conflict ?? tx.error ?? new Error("未能儲存遊戲進度"));
  });
}
