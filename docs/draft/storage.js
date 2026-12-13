import { arenaResult, rosterHistory, MAX_ROSTER_NAME_LENGTH } from "./arena.js";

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
    for (const card of cards) {
      rosters.delete([card.id, "deleted"]);
      rosters.add(card);
    }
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

// Check the entire group inside the same transaction as the writes. In particular,
// a stale tab must not overwrite an edit or delete a newly started season.
function rosterStamp(group) {
  return group && JSON.stringify([group.card.name, group.card.editRevision, group.card.ids,
    group.records.map(({ save }) => [save.id, save.rev]).sort()]);
}

async function changeRoster(expected, stores, change) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(["saves", "rosters", "analyses", ...stores], "readwrite");
    const saves = tx.objectStore("saves"), archive = tx.objectStore("rosters");
    const sessions = saves.getAll(), entries = archive.getAll();
    let error;
    entries.onsuccess = () => {
      try {
        const history = rosterHistory(sessions.result, entries.result);
        const group = history.groups.find(row => row.card.id === expected.card.id);
        if (rosterStamp(group) !== rosterStamp(expected)) throw new Error("陣容已變更，請重新開啟後再操作。");
        change({ tx, saves, archive, history, group, entries: entries.result, sessions: sessions.result });
      } catch (reason) {
        error = reason;
        tx.abort();
      }
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(error ?? tx.error ?? new Error("無法更新陣容"));
  });
}

const seasonKeys = id => IDBKeyRange.bound([id], [id, []], false, true);

export function updateRoster(group, card, lineup) {
  return changeRoster(group, [], ({ tx, saves, archive, group: current }) => {
    if (card.id !== current.card.id || card.editRevision !== (current.card.editRevision ?? 0) + 1) {
      throw new Error("請重新開啟陣容再儲存。");
    }
    if (lineup) {
      const prior = current.records.find(row => row.side === 0 && row.save.id === lineup.id)?.save;
      if (prior?.phase !== "lineup" || prior.rev !== lineup.rev || prior.poolKey !== card.poolKey) {
        throw new Error("開季名單已變更，請重新開啟。");
      }
      saves.put({ ...lineup, rev: (prior.rev ?? 0) + 1, updatedAt: new Date().toISOString() });
      tx.objectStore("analyses").delete(seasonKeys(lineup.id));
    }
    archive.put(card);
  });
}

export function deleteRoster(expected) {
  return changeRoster(expected, ["games", "pools", "arenaResults"], ({ tx, saves, archive, history, group, entries, sessions }) => {
    const id = group.card.id;
    const linked = new Set(group.records.map(row => row.save.id));
    const shared = new Set(history.groups.filter(other => other !== group)
      .flatMap(other => other.records.map(row => row.save.id)).filter(key => linked.has(key)));
    const removed = new Set([...linked].filter(key => !shared.has(key)));
    const pools = new Set([group.card.poolKey]);
    for (const row of entries) {
      const key = Array.isArray(row.id) ? row.id[0] : row.id;
      if (history.idFor(key) !== id) continue;
      archive.delete(row.id);
      if (row.poolKey) pools.add(row.poolKey);
      if (shared.size && key !== id && row.rosterId) archive.put({ id: key, rosterId: id });
    }
    // Keep a deletion marker so snapshots in shared games cannot recreate this card.
    if (shared.size || sessions.some(row => row.phase === "draft" && row.arena?.rival.id === id)) {
      archive.put({ id: [id, "deleted"], deleted: true });
    }
    for (const session of sessions) {
      if (!removed.has(session.id)) continue;
      pools.add(session.poolKey);
      saves.delete(session.id);
      tx.objectStore("games").delete(seasonKeys(session.id));
      tx.objectStore("analyses").delete(seasonKeys(session.id));
      if (shared.size && session.id !== id) archive.put({ id: session.id, rosterId: id });
    }
    for (const session of sessions) if (!removed.has(session.id)) pools.delete(session.poolKey);
    for (const row of entries) if (history.idFor(row.id) !== id) pools.delete(row.poolKey);
    for (const key of pools) if (key) tx.objectStore("pools").delete(key);
    const results = tx.objectStore("arenaResults").openCursor();
    results.onsuccess = () => {
      const cursor = results.result;
      if (!cursor) return;
      if (cursor.value.cards.some(key => history.idFor(key) === id)) cursor.delete();
      cursor.continue();
    };
    const ranked = tx.objectStore("analyses").get(RANKED_RESULT);
    ranked.onsuccess = () => {
      if (ranked.result?.table.some(row => row.id === id)) tx.objectStore("analyses").delete(RANKED_RESULT);
    };
  });
}

export async function deleteSave(id, expectedRevision, rosterId) {
  const db = await open();
  const keys = seasonKeys(id);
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
        const archived = archive.get(card.id);
        archived.onsuccess = () => {
          if (!archived.result || (card.id === save.id && (card.editRevision ?? 0) >= (archived.result.editRevision ?? 0))) archive.put(card);
        };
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
