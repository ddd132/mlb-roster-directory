'use strict';
// The v1 index and old {rev,json} snapshots stay readable in place. A revision
// owns its manifest and every part keyed [rev, n]. Never share parts between saves.
const DynastyStore = (() => {
  const DB = 'mlb-dynasty-progress',
    meta = 'careers',
    body = 'snapshots';
  const range = (rev) => IDBKeyRange.bound([rev, 0], [rev, Infinity]);
  const missing = () => Error('找不到完整的進度資料。請重試，或展開「上一個進度」讀取備份。');
  const stale = () => Error('另一個分頁已更新這筆進度。請從「我的存檔」重新選擇。');
  const timeout = () => Error('瀏覽器存取逾時，請重試。');
  const yieldTask = () => new Promise((resolve) => setTimeout(resolve, 0));

  // Use one connection per transaction. A suspended tab can otherwise keep
  // reusing a dead IndexedDB connection after the browser wakes up.
  function transaction(stores, mode, run) {
    return new Promise((resolve, reject) => {
      let conn,
        tx,
        result,
        done = false;
      const finish = (error) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (error)
          try {
            tx?.abort();
          } catch {}
        conn?.close();
        if (error) reject(error);
        else resolve(result);
      };
      const timer = setTimeout(() => finish(timeout()), 15000);
      const guard = (fn) => () => {
        if (done) return;
        try {
          fn();
        } catch (e) {
          finish(e);
        }
      };
      let req;
      try {
        req = indexedDB.open(DB, 1);
      } catch (e) {
        finish(e);
        return;
      }
      req.onupgradeneeded = () => {
        if (done) {
          req.transaction.abort();
          return;
        }
        req.result.createObjectStore(meta);
        req.result.createObjectStore(body);
      };
      req.onblocked = () => finish(Error('請先關閉其他王朝模式分頁，再重試。'));
      req.onerror = () => finish(req.error);
      req.onsuccess = () => {
        conn = req.result;
        if (done) {
          conn.close();
          return;
        }
        guard(() => {
          conn.onversionchange = () => finish(stale());
          conn.onclose = () => finish(Error('儲存連線已中斷，請重試。'));
          try {
            tx = conn.transaction(stores, mode, { durability: 'strict' });
          } catch {
            tx = conn.transaction(stores, mode);
          }
          tx.onabort = () => finish(tx.error || Error('存取已中斷，請重試。'));
          tx.oncomplete = () => finish();
          const read = (request, fn) => {
            request.onsuccess = guard(() => fn(request.result));
          };
          run(tx, read, (value) => {
            result = value;
          });
        })();
      };
    });
  }

  async function retryRead(read) {
    try {
      return await read();
    } catch (e) {
      if (e.name === 'SecurityError') throw e;
      await yieldTask();
      return read(true);
    }
  }
  async function list() {
    const rows = await retryRead(() =>
      transaction([meta], 'readonly', (tx, read, set) => {
        read(tx.objectStore(meta).getAll(), set);
      }),
    );
    return rows.sort((a, b) => (b.playedAt ?? b.at) - (a.playedAt ?? a.at));
  }

  // Encode bounded groups and yield during long careers. Never await compression
  // inside an IndexedDB transaction (WebKit may auto-commit between tasks).
  async function transform(bytes, stream) {
    let timer;
    try {
      return await Promise.race([
        new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(timeout()), 15000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  }
  async function pack(world) {
    const { ps, archive, ...core } = world;
    const gzip = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
    const sizes = [],
      parts = [],
      years = Object.keys(archive);
    let last = performance.now();
    async function add(value) {
      const raw = new TextEncoder().encode(JSON.stringify(value));
      const bytes = gzip ? new Uint8Array(await transform(raw, new CompressionStream('gzip'))) : raw;
      sizes.push(bytes.length);
      if (bytes.length <= 524288) parts.push(bytes);
      else for (let i = 0; i < bytes.length; i += 524288) parts.push(bytes.slice(i, i + 524288));
      if (performance.now() - last > 35) {
        await yieldTask();
        last = performance.now();
      }
    }
    await add(core);
    for (let i = 0; i < ps.length; i += 512) await add(ps.slice(i, i + 512));
    for (const year of years) await add(archive[year]);
    return { manifest: { format: 2, gzip, sizes, years, count: ps.length }, parts };
  }
  async function unpack(header, parts, fetchParts) {
    if (typeof header.json === 'string') return JSON.parse(header.json);
    const { format, gzip, sizes, years, count } = header;
    if (format !== 2 || !sizes?.length || !Array.isArray(years)) throw missing();
    if (gzip && typeof DecompressionStream !== 'function') throw Error('需要支援 gzip 的瀏覽器才能讀取這份存檔。');
    let at = 0, consumed = 0,
      world;
    const offset = sizes.length - years.length;
    for (let i = 0; i < sizes.length; i++) {
      const bytes = new Uint8Array(sizes[i]);
      for (let j = 0; j < bytes.length; ) {
        if (fetchParts && at === parts.length) {
          parts = await fetchParts(consumed);
          at = 0;
        }
        const next = parts[at];
        consumed++;
        parts[at++] = null;
        if (!next?.length || j + next.length > bytes.length) throw missing();
        bytes.set(next, j);
        j += next.length;
      }
      const data = gzip ? await transform(bytes, new DecompressionStream('gzip')) : bytes;
      const value = JSON.parse(new TextDecoder().decode(data));
      if (!i) world = { ...value, ps: [], archive: {} };
      else if (i < offset) world.ps.push(...value);
      else world.archive[years[i - offset]] = value;
      if (!gzip && i % 4 === 0) await yieldTask();
    }
    if (at !== parts.length || world.ps.length !== count) throw missing();
    return world;
  }
  async function load(m) {
    const header = await retryRead((retry) =>
      transaction([body], 'readonly', (tx, read, set) => {
        const store = tx.objectStore(body);
        read(retry ? store.openCursor(m.rev) : store.get(m.rev), (result) => {
          const header = retry ? result?.value : result;
          if (!header || header.rev !== m.rev) throw missing();
          set(header);
        });
      }),
    );
    // Each revision is immutable. Fetch at most 4 MiB per transaction, so
    // decompression never holds a second complete copy of a long career.
    return unpack(header, [], (offset) => retryRead(() =>
      transaction([body], 'readonly', (tx, read, set) => {
        const keys = IDBKeyRange.bound([m.rev, offset], [m.rev, offset + 7]);
        read(tx.objectStore(body).getAll(keys), set);
      }),
    ));
  }

  function removeRevision(store, rev) {
    store.delete(rev);
    store.delete(range(rev));
  }

  // Only the exact revision shown in the confirmation may be removed.
  // Read its backup from the index inside the same transaction.
  function remove(rev) {
    return transaction([meta, body], 'readwrite', (tx, read) => {
      const index = tx.objectStore(meta);
      read(index.get(rev), (current) => {
        if (!current || current.rev !== rev) throw stale();
        const store = tx.objectStore(body);
        removeRevision(store, rev);
        if (current.previous) removeRevision(store, current.previous.rev);
        index.delete(rev);
      });
    });
  }

  // Compare and write under the same lock. A stale tab must never resurrect
  // a revision or delete a backup already rotated by another tab.
  function update(target, packed, row) {
    return transaction(packed ? [meta, body] : [meta], 'readwrite', (tx, read, set) => {
      const index = tx.objectStore(meta);
      function commit(current) {
        if (target && current?.rev !== target.rev) throw stale();
        if (!packed) {
          const selected = { ...current, playedAt: Date.now() };
          index.put(selected, current.rev);
          set(selected);
          return;
        }
        const store = tx.objectStore(body);
        packed.parts.forEach((part, i) => {
          store.add(part, [row.rev, i]);
          packed.parts[i] = null;
        });
        store.add({ ...packed.manifest, rev: row.rev }, row.rev);
        index.add(row, row.rev);
        if (current) {
          index.delete(current.rev);
          if (row.previous?.rev !== current.rev) removeRevision(store, current.rev);
          if (current.previous && row.previous?.rev !== current.previous.rev) removeRevision(store, current.previous.rev);
        }
        set(row);
      }
      if (target) read(index.get(target.rev), commit);
      else commit();
    });
  }
  async function write(world, target, unchanged, row) {
    const packed = await pack(world);
    row.previous = unchanged && target.previous ? target.previous : target ? { ...target, previous: null } : null;
    return update(target, packed, row);
  }
  // Keep the portable format as one JSON object (optionally one gzip member).
  // Only stringify a batch of players or one season at a time.
  function* fragments(world) {
    const { ps, archive, ...core } = world;
    const start = JSON.stringify(core);
    yield start.slice(0, -1) + (start.length > 2 ? ',' : '') + '"ps":[';
    for (let i = 0; i < ps.length; i += 128)
      yield (i ? ',' : '') + JSON.stringify(ps.slice(i, i + 128)).slice(1, -1);
    yield '],"archive":{';
    let comma = '';
    for (const year of Object.keys(archive)) {
      const value = JSON.stringify(archive[year]);
      if (value === undefined) continue;
      yield comma + JSON.stringify(year) + ':' + value;
      comma = ',';
    }
    yield '}}';
  }
  async function portable(world) {
    const zip = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
    const encoder = new TextEncoder(), iterator = fragments(world);
    let last = performance.now();
    const stream = new ReadableStream({
      async pull(controller) {
        if (performance.now() - last > 30) {
          await yieldTask();
          last = performance.now();
        }
        const item = iterator.next();
        if (item.done) controller.close();
        else controller.enqueue(encoder.encode(item.value));
      },
    });
    const file = await new Response(zip ? stream.pipeThrough(new CompressionStream('gzip')) : stream,
      { headers: { 'Content-Type': zip ? 'application/octet-stream' : 'application/json' } }).blob();
    return { file, zip };
  }

  // Split only at JSON member boundaries. JSON.parse still validates each
  // member, including escaped quotes and nested structures inside box scores.
  async function readFile(file) {
    const zip = new Uint8Array(await file.slice(0, 1).arrayBuffer())[0] === 31;
    if (zip && typeof DecompressionStream !== 'function') throw Error('請用支援 gzip 的新版瀏覽器開啟。');
    const source = file.stream();
    const reader = (zip ? source.pipeThrough(new DecompressionStream('gzip')) : source).getReader();
    const decoder = new TextDecoder('utf-8', { fatal: true }), world = {};
    let group = '', depth = 0, quoted = false, escaped = false, ended = false;
    let part = '', first = true, completedGroup = false, last = performance.now();
    const invalid = () => { throw new SyntaxError('存檔內容不完整或格式錯誤。'); };
    function finish(closing) {
      if (completedGroup) {
        if (part.trim()) invalid();
        completedGroup = false;
      } else if (!part.trim()) {
        if (!first || !closing) invalid();
      } else if (group === 'ps') world.ps.push(JSON.parse(part));
      else {
        const obj = JSON.parse('{' + part + '}');
        const keys = Object.keys(obj);
        if (keys.length !== 1 || keys[0] === '__proto__') invalid();
        (group ? world.archive : world)[keys[0]] = obj[keys[0]];
      }
      part = '';
      first = false;
    }
    function feed(text) {
      let start = 0;
      for (let i = 0; i < text.length; i++) {
        const c = text[i];
        if (quoted) {
          if (escaped) escaped = false;
          else if (c === '\\') escaped = true;
          else if (c === '"') quoted = false;
          continue;
        }
        if (!depth) {
          if (/\s/.test(c)) continue;
          if (ended || c !== '{') invalid();
          depth = 1;
          start = i + 1;
        } else if (c === '"') quoted = true;
        else if (c === '{' || c === '[') {
          if (depth === 1 && !completedGroup) {
            part += text.slice(start, i);
            start = i;
            if ((c === '[' && /^\s*"ps"\s*:\s*$/.test(part)) ||
                (c === '{' && /^\s*"archive"\s*:\s*$/.test(part))) {
              group = c === '[' ? 'ps' : 'archive';
              world[group] = group === 'ps' ? [] : {};
              first = true;
              part = '';
              start++;
            }
          }
          depth++;
        } else if (c === ',' || c === '}' || c === ']') {
          if (depth === (group ? 2 : 1)) {
            part += text.slice(start, i);
            start = i + 1;
            finish(c !== ',');
            if (c !== ',') {
              if (c !== (group === 'ps' ? ']' : '}')) invalid();
              if (group) {
                group = '';
                completedGroup = true;
              } else ended = true;
            }
          }
          if (c !== ',') depth--;
        }
      }
      if (depth) part += text.slice(start);
    }
    try {
      for (;;) {
        const { done, value } = await reader.read();
        feed(decoder.decode(value, { stream: !done }));
        if (done) break;
        if (performance.now() - last > 30) {
          await yieldTask();
          last = performance.now();
        }
      }
      if (!ended) invalid();
      return world;
    } finally {
      await reader.cancel().catch(() => {});
    }
  }
  return { portable, readFile, list, load, write, remove, select: (target) => update(target) };
})();
