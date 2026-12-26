// Google Drive through the person's own claude.ai connector (mcp capability).
// No file or folder id is written in the code: the person picks folders in the app.

export const DRIVE = 'Google Drive';
export const FOLDER = 'application/vnd.google-apps.folder';
export const READABLE = /^(application\/pdf|application\/vnd\.google-apps\.document|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|application\/msword|application\/vnd\.oasis\.opendocument\.text|text\/)/;

let mcpP = null;
export function mcp() {
  if (!mcpP) mcpP = (window.claude && window.claude.use ? window.claude.use('mcp') : Promise.resolve(null)).catch(() => null);
  return mcpP;
}

export async function available() { return !!(await mcp()); }

async function call(tool, input, opts) {
  const m = await mcp();
  if (!m) throw { code: 'not_granted' };
  const res = await m.callTool(DRIVE, tool, input, opts || { cache: false });
  return res && res.payload;
}

const q = (s) => String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'");

export function message(e) {
  const c = e && e.code;
  if (c === 'not_granted' || c === 'capability_disabled' || c === 'capability_removed') return 'Chế độ xem này không dùng được Google Drive. Mở app trong claude.ai để kết nối.';
  if (c === 'server_not_connected') return 'Chưa kết nối Google Drive. Vào claude.ai, mục Settings, Connectors để thêm Google Drive.';
  if (c === 'needs_reauth') return 'Google Drive cần đăng nhập lại trong claude.ai, mục Settings, Connectors.';
  if (c === 'approval_required' || c === 'consent_required' || c === 'not_in_manifest') return 'Cần cho phép app dùng Google Drive. Bấm lại và chọn Cho phép.';
  if (c === 'selection_required') return 'Bạn có nhiều kết nối Google Drive: hãy chọn một khi claude.ai hỏi.';
  if (c === 'rate_limited') return 'Google Drive đang bận. Thử lại sau ít phút.';
  if (c === 'empty') return 'Tài liệu này không có chữ để đọc (có thể là bản scan).';
  return 'Chưa làm được với Google Drive (' + (c || 'lỗi') + '). Thử lại sau.';
}

// Folders whose name contains `name`.
export async function findFolders(name) {
  const p = await call('search_files', { query: "mimeType = '" + FOLDER + "' and title contains '" + q(name) + "' and trashed = false", pageSize: 20, excludeContentSnippets: true });
  return ((p && p.files) || []).map((f) => ({ id: f.id, name: f.title, url: f.viewUrl }));
}

// Readable files in a folder and its subfolders (to `depth` levels).
export async function listFolder(root, depth = 2, onProgress) {
  const out = [];
  let frontier = [{ id: root.id, path: '' }];
  let calls = 0;
  for (let lvl = 0; lvl <= depth && frontier.length && calls < 60; lvl++) {
    const next = [];
    for (const f of frontier) {
      let token = null;
      do {
        const input = { query: "parentId = '" + q(f.id) + "' and trashed = false", pageSize: 100, excludeContentSnippets: true };
        if (token) input.pageToken = token;
        const p = (await call('search_files', input)) || {};
        calls++;
        for (const x of p.files || []) {
          if (x.mimeType === FOLDER) next.push({ id: x.id, path: (f.path ? f.path + ' › ' : '') + x.title });
          else if (READABLE.test(x.mimeType || '') && !/^Ghi chú · /.test(x.title || '') && !/^PolyKnow ·/.test(x.title || '')) {
            out.push({ id: x.id, title: x.title, mime: x.mimeType, mod: x.modifiedTime || '', url: x.viewUrl || '', path: f.path, root: root.id, parent: f.id });
          }
        }
        token = p.nextPageToken && (p.files || []).length ? p.nextPageToken : null;
        if (onProgress) onProgress(out.length);
      } while (token && calls < 60);
    }
    frontier = next;
  }
  return out;
}

export async function readText(fileId) {
  const p = await call('read_file_content', { fileId });
  const text = typeof p === 'string' ? p : (p && (p.fileContent || p.content || p.text)) || '';
  if (!text.trim()) throw { code: 'empty' };
  return text;
}

// Creates a file; Markdown becomes a Google Doc unless `raw` is set.
export async function createText(title, parentId, text, raw) {
  const input = { title, textContent: text, contentMimeType: raw ? 'application/json' : 'text/markdown' };
  if (parentId) input.parentId = parentId;
  if (raw) input.disableConversionToGoogleType = true;
  const f = (await call('create_file', input)) || {};
  return { id: f.id, url: typeof f.viewUrl === 'string' && f.viewUrl.startsWith('https://') ? f.viewUrl : '' };
}

export async function trash(fileId) {
  try { await call('trash_file', { fileId }); } catch (e) { /* an old copy left behind is harmless */ }
}

// The app's own folder "PolyKnow" in My Drive, made on first use.
export async function appFolder() {
  const p = await call('search_files', { query: "mimeType = '" + FOLDER + "' and title = 'PolyKnow' and parentId = 'root' and trashed = false", pageSize: 5, excludeContentSnippets: true }).catch(() => null);
  const hit = p && p.files && p.files[0];
  if (hit) return { id: hit.id, name: hit.title };
  const f = (await call('create_file', { title: 'PolyKnow', contentMimeType: FOLDER, parentId: 'root' })) || {};
  return { id: f.id, name: 'PolyKnow' };
}
