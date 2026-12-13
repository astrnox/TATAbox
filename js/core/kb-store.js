/**
 * ============================================================
 * TATABOX — 用户自定义知识库（Issue #231，纯前端最小可用）
 * ------------------------------------------------------------
 * window.KBStore
 *   addDocument({ name, type, text }) → Promise<doc>
 *   listDocuments()                   → Promise<doc[]>
 *   removeDocument(id)                → Promise<boolean>
 *   search(query, topK)               → Promise<hit[]>
 *   clear()                           → Promise<boolean>
 *   isAvailable()                     → boolean（false = 仅内存，刷新即丢）
 *   chunkText(text)                   → string[]（分块结果，便于调试）
 *
 * 存储后端（不引入新库）：
 *   1) 站点已加载 window.Dexie → 复用 Dexie，库名 tatabox-kb；
 *   2) 否则用原生 indexedDB（同一库名/版本/对象仓）；
 *   3) 都不可用 → 内存后备（当前会话有效，不抛错）。
 *   对象仓：documents{ id, name, type, createdAt, chars, chunkCount }
 *           chunks{ id, docId, docName, idx, text }
 *
 * 分块：按空行段落切分，累积到约 800 字成块；单段超 1200 字按句末标点再切。
 * 检索：query 关键词（中文 2-gram + 英文/数字词）命中次数 +
 *       开头命中加权 / 长度归一 打分，返回 topK 片段（无需向量、无网络）。
 * ============================================================
 */
(function () {
  'use strict';

  var DB_NAME = 'tatabox-kb';
  var DB_VERSION = 1;
  var DOC_STORE = 'documents';
  var CHUNK_STORE = 'chunks';
  var CHUNK_TARGET = 800;   // 目标块长（字）
  var CHUNK_MAX = 1200;     // 单块上限，超过则二次切分
  var TERM_LIMIT = 24;      // 参与打分的最大关键词数

  var _backend = null;      // 'dexie' | 'idb' | 'memory'
  var _dexieDb = null;
  var _idbPromise = null;
  var _memory = { docs: {}, chunks: {} };

  function _uid(prefix) {
    return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /* ---------------- 分块 ---------------- */

  function _splitLong(text) {
    var out = [];
    var rest = text;
    while (rest.length > CHUNK_MAX) {
      var cut = -1;
      var from = Math.min(rest.length - 1, CHUNK_TARGET);
      for (var i = from; i > 200; i--) {
        if (/[。！？!?；;\n]/.test(rest.charAt(i))) { cut = i + 1; break; }
      }
      if (cut < 0) cut = CHUNK_TARGET;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (rest) out.push(rest);
    return out;
  }

  function chunkText(text) {
    var src = String(text == null ? '' : text).replace(/\r\n?/g, '\n').trim();
    if (!src) return [];

    var paragraphs = src.split(/\n\s*\n+/);
    var pieces = [];
    for (var i = 0; i < paragraphs.length; i++) {
      var p = paragraphs[i].trim();
      if (!p) continue;
      if (p.length > CHUNK_MAX) pieces = pieces.concat(_splitLong(p));
      else pieces.push(p);
    }

    var chunks = [];
    var buf = '';
    for (var j = 0; j < pieces.length; j++) {
      var piece = pieces[j];
      if (!buf) { buf = piece; continue; }
      if (buf.length + piece.length + 2 <= CHUNK_TARGET) buf += '\n\n' + piece;
      else { chunks.push(buf); buf = piece; }
    }
    if (buf) chunks.push(buf);

    var result = [];
    for (var k = 0; k < chunks.length; k++) {
      if (chunks[k].length > CHUNK_MAX) result = result.concat(_splitLong(chunks[k]));
      else result.push(chunks[k]);
    }
    return result;
  }

  /* ---------------- 检索打分 ---------------- */

  function _normalize(s) {
    return String(s == null ? '' : s).toLowerCase();
  }

  function extractTerms(query) {
    var s = _normalize(query);
    if (!s.trim()) return [];
    var terms = [];
    function add(t) {
      if (!t || terms.indexOf(t) >= 0 || terms.length >= TERM_LIMIT) return;
      terms.push(t);
    }
    var latin = s.match(/[a-z0-9][a-z0-9\-]{1,}/g) || [];
    for (var i = 0; i < latin.length; i++) add(latin[i]);
    var zh = s.replace(/[^\u4e00-\u9fa5]+/g, ' ');
    var segs = zh.split(/\s+/);
    for (var j = 0; j < segs.length; j++) {
      var seg = segs[j];
      if (!seg) continue;
      if (seg.length === 1) { add(seg); continue; }
      for (var k = 0; k + 1 < seg.length; k++) add(seg.substr(k, 2));
    }
    if (!terms.length) add(s.trim());
    return terms;
  }

  function scoreChunk(text, terms) {
    var t = _normalize(text);
    if (!t || !terms.length) return 0;
    var score = 0;
    var matched = 0;
    var firstPos = -1;
    for (var i = 0; i < terms.length; i++) {
      var term = terms[i];
      var idx = t.indexOf(term);
      if (idx < 0) continue;
      matched++;
      var hits = 0;
      var pos = idx;
      while (pos >= 0 && hits < 24) { hits++; pos = t.indexOf(term, pos + term.length); }
      score += hits * (term.length >= 2 ? 2 : 1);
      if (idx < 120) score += 1.5;               // 开头命中（多为标题/要点）加权
      if (firstPos < 0 || idx < firstPos) firstPos = idx;
    }
    if (!matched) return 0;
    score *= (0.5 + 0.5 * matched / terms.length); // 命中覆盖率
    if (firstPos >= 0) score += 2 / (1 + firstPos / 200);
    return score / Math.sqrt(1 + t.length / 400);  // 长度归一，避免长块占优
  }

  /* ---------------- 内存后备 ---------------- */

  function _memoryOps() {
    return {
      listDocs: function () {
        return Promise.resolve(Object.keys(_memory.docs).map(function (k) { return _memory.docs[k]; }));
      },
      listChunks: function () {
        return Promise.resolve(Object.keys(_memory.chunks).map(function (k) { return _memory.chunks[k]; }));
      },
      putDoc: function (doc) {
        _memory.docs[doc.id] = doc;
        return Promise.resolve(doc);
      },
      putChunks: function (list) {
        for (var i = 0; i < list.length; i++) _memory.chunks[list[i].id] = list[i];
        return Promise.resolve(list.length);
      },
      deleteDoc: function (id) {
        delete _memory.docs[id];
        Object.keys(_memory.chunks).forEach(function (k) {
          if (_memory.chunks[k].docId === id) delete _memory.chunks[k];
        });
        return Promise.resolve(true);
      },
      clear: function () {
        _memory = { docs: {}, chunks: {} };
        return Promise.resolve(true);
      }
    };
  }

  /* ---------------- Dexie 后端 ---------------- */

  function _ensureDexie() {
    if (_dexieDb) return _dexieDb;
    if (!window.Dexie) return null;
    try {
      var db = new window.Dexie(DB_NAME);
      var schema = {};
      schema[DOC_STORE] = 'id, createdAt, name';
      schema[CHUNK_STORE] = 'id, docId';
      db.version(DB_VERSION).stores(schema);
      _dexieDb = db;
      return db;
    } catch (e) {
      return null;
    }
  }

  function _dexieOps(db) {
    return {
      listDocs: function () { return db.table(DOC_STORE).toArray(); },
      listChunks: function () { return db.table(CHUNK_STORE).toArray(); },
      putDoc: function (doc) {
        return db.table(DOC_STORE).put(doc).then(function () { return doc; });
      },
      putChunks: function (list) { return db.table(CHUNK_STORE).bulkPut(list); },
      deleteDoc: function (id) {
        return db.transaction('rw', db.table(DOC_STORE), db.table(CHUNK_STORE), function () {
          return db.table(CHUNK_STORE).where('docId').equals(id).delete().then(function () {
            return db.table(DOC_STORE).delete(id);
          });
        }).then(function () { return true; });
      },
      clear: function () {
        return db.transaction('rw', db.table(DOC_STORE), db.table(CHUNK_STORE), function () {
          return db.table(CHUNK_STORE).clear().then(function () {
            return db.table(DOC_STORE).clear();
          });
        }).then(function () { return true; });
      }
    };
  }

  /* ---------------- 原生 IndexedDB 后端 ---------------- */

  function _openNative() {
    if (_idbPromise) return _idbPromise;
    _idbPromise = new Promise(function (resolve, reject) {
      var req;
      try {
        req = window.indexedDB.open(DB_NAME, DB_VERSION);
      } catch (e) {
        reject(e);
        return;
      }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(DOC_STORE)) {
          db.createObjectStore(DOC_STORE, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(CHUNK_STORE)) {
          var store = db.createObjectStore(CHUNK_STORE, { keyPath: 'id' });
          store.createIndex('docId', 'docId', { unique: false });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB 打开失败')); };
    });
    return _idbPromise;
  }

  function _idbRun(storeName, mode, fn) {
    return _openNative().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx;
        try { tx = db.transaction(storeName, mode); }
        catch (e) { reject(e); return; }
        var store = tx.objectStore(storeName);
        var req;
        try { req = fn(store); }
        catch (e2) { reject(e2); return; }
        tx.oncomplete = function () { resolve(req && req.result); };
        tx.onerror = function () { reject(tx.error || new Error('IndexedDB 事务失败')); };
        tx.onabort = function () { reject(tx.error || new Error('IndexedDB 事务中止')); };
      });
    });
  }

  function _idbOps() {
    return {
      listDocs: function () {
        return _idbRun(DOC_STORE, 'readonly', function (s) { return s.getAll(); })
          .then(function (r) { return r || []; });
      },
      listChunks: function () {
        return _idbRun(CHUNK_STORE, 'readonly', function (s) { return s.getAll(); })
          .then(function (r) { return r || []; });
      },
      putDoc: function (doc) {
        return _idbRun(DOC_STORE, 'readwrite', function (s) { return s.put(doc); })
          .then(function () { return doc; });
      },
      putChunks: function (list) {
        if (!list || !list.length) return Promise.resolve(0);
        return _openNative().then(function (db) {
          return new Promise(function (resolve, reject) {
            var tx = db.transaction(CHUNK_STORE, 'readwrite');
            var store = tx.objectStore(CHUNK_STORE);
            for (var i = 0; i < list.length; i++) store.put(list[i]);
            tx.oncomplete = function () { resolve(list.length); };
            tx.onerror = function () { reject(tx.error || new Error('IndexedDB 写入失败')); };
          });
        });
      },
      deleteDoc: function (id) {
        return _openNative().then(function (db) {
          return new Promise(function (resolve, reject) {
            var tx = db.transaction([DOC_STORE, CHUNK_STORE], 'readwrite');
            tx.objectStore(DOC_STORE).delete(id);
            var store = tx.objectStore(CHUNK_STORE);
            var range = window.IDBKeyRange ? window.IDBKeyRange.only(id) : id;
            var cursorReq = store.index('docId').openCursor(range);
            cursorReq.onsuccess = function () {
              var cur = cursorReq.result;
              if (cur) { store.delete(cur.primaryKey); cur.continue(); }
            };
            tx.oncomplete = function () { resolve(true); };
            tx.onerror = function () { reject(tx.error || new Error('IndexedDB 删除失败')); };
          });
        });
      },
      clear: function () {
        return _idbRun(CHUNK_STORE, 'readwrite', function (s) { return s.clear(); })
          .then(function () { return _idbRun(DOC_STORE, 'readwrite', function (s) { return s.clear(); }); })
          .then(function () { return true; });
      }
    };
  }

  /* ---------------- 后端选择（含降级） ---------------- */

  function _detectBackend() {
    if (_backend) return _backend;
    try {
      if (!window.indexedDB) {
        _backend = 'memory';
        return _backend;
      }
    } catch (e) {
      _backend = 'memory';
      return _backend;
    }
    if (_ensureDexie()) {
      _backend = 'dexie';
      return _backend;
    }
    _backend = 'idb';
    return _backend;
  }

  function _ops(backend) {
    if (backend === 'dexie') return _dexieOps(_dexieDb);
    if (backend === 'idb') return _idbOps();
    return _memoryOps();
  }

  /** 执行一次存储操作；后端异常时降级为内存，保证 UI 不中断 */
  function _run(action) {
    var backend = _detectBackend();
    return Promise.resolve()
      .then(function () { return action(_ops(backend)); })
      .catch(function (err) {
        if (backend === 'memory') throw err;
        console.warn('[KBStore] 存储后端不可用，降级为内存存储：', err && err.message ? err.message : err);
        _backend = 'memory';
        return action(_memoryOps());
      });
  }

  /* ---------------- 对外 API ---------------- */

  function addDocument(input) {
    input = input || {};
    var text = String(input.text == null ? '' : input.text).trim();
    if (!text) return Promise.reject(new Error('内容为空，未导入'));
    var chunks = chunkText(text);
    if (!chunks.length) return Promise.reject(new Error('内容为空，未导入'));

    var now = Date.now();
    var doc = {
      id: _uid('kb_'),
      name: String(input.name == null ? '' : input.name).trim() ||
        ('未命名资料 ' + new Date(now).toLocaleString('zh-CN')),
      type: input.type || 'text',
      createdAt: now,
      chars: text.length,
      chunkCount: chunks.length
    };
    var records = chunks.map(function (chunk, i) {
      return { id: doc.id + '#' + i, docId: doc.id, docName: doc.name, idx: i, text: chunk };
    });

    return _run(function (ops) {
      return ops.putChunks(records).then(function () { return ops.putDoc(doc); });
    }).then(function () { return doc; });
  }

  function listDocuments() {
    return _run(function (ops) { return ops.listDocs(); }).then(function (docs) {
      return (docs || []).map(function (d) {
        return {
          id: d.id,
          name: d.name,
          type: d.type,
          createdAt: d.createdAt,
          chars: d.chars || 0,
          chunkCount: d.chunkCount || 0
        };
      }).sort(function (a, b) { return (b.createdAt || 0) - (a.createdAt || 0); });
    });
  }

  function removeDocument(id) {
    if (!id) return Promise.resolve(false);
    return _run(function (ops) { return ops.deleteDoc(id); }).then(function () { return true; });
  }

  function clear() {
    return _run(function (ops) { return ops.clear(); }).then(function () { return true; });
  }

  function search(query, topK) {
    topK = Math.max(1, Math.min(10, Number(topK) || 5));
    var terms = extractTerms(query);
    if (!terms.length) return Promise.resolve([]);
    return _run(function (ops) { return ops.listChunks(); }).then(function (all) {
      var hits = [];
      (all || []).forEach(function (c) {
        var text = c && c.text ? c.text : '';
        var score = scoreChunk(text, terms);
        if (score <= 0) return;
        hits.push({
          id: c.id,
          docId: c.docId,
          docName: c.docName || '',
          idx: c.idx || 0,
          text: text,
          score: Math.round(score * 100) / 100
        });
      });
      hits.sort(function (a, b) { return b.score - a.score; });
      return hits.slice(0, topK);
    });
  }

  function isAvailable() {
    return _detectBackend() !== 'memory';
  }

  window.KBStore = {
    addDocument: addDocument,
    listDocuments: listDocuments,
    removeDocument: removeDocument,
    search: search,
    clear: clear,
    isAvailable: isAvailable,
    chunkText: chunkText
  };
})();
