const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFile } = require('child_process');

const ROOT_DIR = path.resolve(__dirname, '..');
const POSTED_FILE = process.env.POSTED_FILE_PATH || path.join(ROOT_DIR, 'posted_videos.xlsx');

function getFfmpegBinary() {
  const localBin = path.join(ROOT_DIR, 'bin', 'ffmpeg');
  if (fs.existsSync(localBin)) return localBin;
  return 'ffmpeg';
}

function getMasterFilePath() {
  const envPath = process.env.VIDEOS_FILE_PATH;
  if (envPath && fs.existsSync(envPath)) return envPath;
  const externalPath = '/home/ngoctien/ngoctien/code/n8n/collect-data-automation/data/videos.xlsx';
  if (fs.existsSync(externalPath)) return externalPath;
  const localPath = path.join(ROOT_DIR, 'videos.xlsx');
  if (fs.existsSync(localPath)) return localPath;
  return envPath || externalPath;
}

// Minimal ZIP reader
function readZipFile(zipPath, targetFileName) {
  if (!fs.existsSync(zipPath)) return null;
  const buf = fs.readFileSync(zipPath);
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end === -1) return null;
  const cdOffset = buf.readUInt32LE(end + 16);
  const cdEntries = buf.readUInt16LE(end + 10);

  let pos = cdOffset;
  for (let i = 0; i < cdEntries; i++) {
    const fnLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const filename = buf.toString('utf8', pos + 46, pos + 46 + fnLen);
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);

    if (filename === targetFileName) {
      const localFnLen = buf.readUInt16LE(localHeaderOffset + 26);
      const localExtraLen = buf.readUInt16LE(localHeaderOffset + 28);
      const dataStart = localHeaderOffset + 30 + localFnLen + localExtraLen;
      const compData = buf.subarray(dataStart, dataStart + compSize);
      if (method === 8) {
        return zlib.inflateRawSync(compData);
      } else if (method === 0) {
        return compData;
      }
    }
    pos += 46 + fnLen + extraLen + commentLen;
  }
  return null;
}

// Minimal XML row parser
function parseSheetRows(sheetXml) {
  const rows = [];
  const rowMatches = sheetXml.match(/<row[^>]*>(.*?)<\/row>/gs);
  if (!rowMatches) return rows;

  const cellRegex = /<c\s+([^>]*?)(?:\/>|>(.*?)<\/c>)/gs;

  for (const rowXml of rowMatches) {
    const rowObj = {};
    cellRegex.lastIndex = 0;
    let match;
    while ((match = cellRegex.exec(rowXml)) !== null) {
      const attrs = match[1];
      const inner = match[2] || '';
      const colMatch = attrs.match(/r="([A-Z]+)\d+"/);
      if (!colMatch) continue;
      const col = colMatch[1];
      const tMatch = inner.match(/<t[^>]*>(.*?)<\/t>/s) || inner.match(/<v>(.*?)<\/v>/s);
      let val = tMatch ? tMatch[1] : '';
      if (val) {
        val = val.replace(/&amp;/g, '&')
                 .replace(/&lt;/g, '<')
                 .replace(/&gt;/g, '>')
                 .replace(/&quot;/g, '"')
                 .replace(/&apos;/g, "'");
      }
      rowObj[col] = val.trim();
    }
    rows.push(rowObj);
  }
  return rows;
}

// Read posted videos set
function getPostedData() {
  const xmlBuf = readZipFile(POSTED_FILE, 'xl/worksheets/sheet1.xml');
  if (!xmlBuf) return { ids: new Set(), lastScheduled: null, count: 0 };
  const rows = parseSheetRows(xmlBuf.toString('utf8'));
  const ids = new Set();
  let lastScheduled = null;

  // Row 1 is header: posted_at (A), video_id (B), original_url (C), title (D), youtube_url (E), youtube_id (F), scheduled_publish_at (G), trigger_type (H)
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const vid = row['B'];
    if (vid) ids.add(String(vid).trim());
    const origUrl = row['C'];
    if (origUrl) ids.add(String(origUrl).trim());
    const sched = row['G'];
    if (sched) {
      const d = new Date(sched);
      if (!isNaN(d.getTime())) {
        if (!lastScheduled || d > lastScheduled) {
          lastScheduled = d;
        }
      }
    }
  }
  return { ids, lastScheduled, count: ids.size };
}

// Calculate the next schedule slots (5 per day: 07:00, 11:30, 15:00, 19:00, 21:30)
function calculateSlots(lastScheduledDate, count = 6) {
  const slots = [];
  const slotsConfig = [
    { hour: 7, minute: 0 },
    { hour: 11, minute: 30 },
    { hour: 15, minute: 0 },
    { hour: 19, minute: 0 },
    { hour: 21, minute: 30 }
  ];

  // Get current date in Vietnam time (UTC+7)
  const nowUtc = new Date();
  // Vietnam time offset is +7 hours = +420 mins
  const vnNow = new Date(nowUtc.getTime() + (7 * 60 + nowUtc.getTimezoneOffset()) * 60000);

  let startDate = new Date(vnNow);
  let lastVn = null;
  if (lastScheduledDate) {
    lastVn = new Date(lastScheduledDate.getTime() + (7 * 60 + lastScheduledDate.getTimezoneOffset()) * 60000);
    if (lastVn > startDate) {
      startDate = new Date(lastVn);
    }
  }

  let curDay = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate());

  while (slots.length < count) {
    for (const sc of slotsConfig) {
      if (slots.length >= count) break;

      const slotDt = new Date(curDay.getFullYear(), curDay.getMonth(), curDay.getDate(), sc.hour, sc.minute, 0);

      // Slot must be in future (with 15 min buffer from right now)
      if (slotDt.getTime() <= vnNow.getTime() + 15 * 60 * 1000) {
        continue;
      }

      // Slot must be strictly after last scheduled slot
      if (lastVn && slotDt.getTime() <= lastVn.getTime()) {
        continue;
      }

      const yyyy = slotDt.getFullYear();
      const mm = String(slotDt.getMonth() + 1).padStart(2, '0');
      const dd = String(slotDt.getDate()).padStart(2, '0');
      const hh = String(slotDt.getHours()).padStart(2, '0');
      const min = String(slotDt.getMinutes()).padStart(2, '0');

      const isoVn = `${yyyy}-${mm}-${dd}T${hh}:${min}:00+07:00`;
      slots.push({
        iso: new Date(isoVn).toISOString(),
        iso_vn: isoVn,
        formatted: `${dd}/${mm}/${yyyy} ${hh}:${min}`,
        slotHour: `${hh}:${min}`
      });
    }
    // Next day
    curDay = new Date(curDay.getTime() + 24 * 60 * 60 * 1000);
  }

  return slots;
}

// Get next N unposted videos from videos.xlsx
function getNextBatch(batchSize = 6) {
  const posted = getPostedData();
  const masterFile = getMasterFilePath();
  const xmlBuf = readZipFile(masterFile, 'xl/worksheets/sheet1.xml');
  if (!xmlBuf) throw new Error(`Cannot read videos.xlsx at: ${masterFile}`);

  const rows = parseSheetRows(xmlBuf.toString('utf8'));
  // Master columns: A:Platform, B:Account, C:Preview, D:Title, E:Likes, F:Views, G:Comments, H:Shares, I:Published At, J:Collected At, K:Video URL, L:Video ID
  const unpostedCandidates = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const vid = row['L'];
    const vUrl = row['K'];
    if (!vid && !vUrl) continue;

    const idKey = String(vid || vUrl).trim();
    const urlKey = vUrl ? String(vUrl).trim() : null;
    if (!posted.ids.has(idKey) && (!urlKey || !posted.ids.has(urlKey))) {
      const pubAt = row['I'] || row['J'] || '';
      const likes = parseInt(row['E'] || '0', 10) || 0;
      const views = parseInt(row['F'] || '0', 10) || 0;
      const comments = parseInt(row['G'] || '0', 10) || 0;
      const shares = parseInt(row['H'] || '0', 10) || 0;
      // Điểm Viral: Lượt tim x 3 + Lượt xem + Bình luận x 5 + Chia sẻ x 10
      const viralScore = (likes * 3) + views + (comments * 5) + (shares * 10);

      unpostedCandidates.push({
        video_id: idKey,
        original_url: vUrl,
        raw_title: row['D'] || row['C'] || '',
        account: row['B'] || '',
        likes: String(likes),
        views: String(views),
        comments: String(comments),
        shares: String(shares),
        viral_score: viralScore,
        published_at: pubAt,
        rowIndex: i
      });
    }
  }

  // Sắp xếp ưu tiên video có điểm tương tác (Views & Likes) cao nhất lên đầu!
  unpostedCandidates.sort((a, b) => {
    if (b.viral_score !== a.viral_score) {
      return b.viral_score - a.viral_score; // Điểm tương tác cao nhất trước
    }
    const vB = parseInt(b.views || '0', 10) || 0;
    const vA = parseInt(a.views || '0', 10) || 0;
    if (vB !== vA) {
      return vB - vA;
    }
    const lB = parseInt(b.likes || '0', 10) || 0;
    const lA = parseInt(a.likes || '0', 10) || 0;
    return lB - lA;
  });

  const unposted = unpostedCandidates.slice(0, batchSize);

  const slots = calculateSlots(posted.lastScheduled, unposted.length);
  const result = unposted.map((item, idx) => ({
    ...item,
    scheduled_publish_at: slots[idx] ? slots[idx].iso : null,
    scheduled_formatted: slots[idx] ? slots[idx].formatted : null,
    slot_hour: slots[idx] ? slots[idx].slotHour : null,
    day_offset: Math.floor(idx / 5) + 1,
    batch_index: idx + 1
  }));

  return {
    total_posted_so_far: posted.count,
    batch_count: result.length,
    items: result
  };
}

const https = require('https');
const http = require('http');

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

function postJson(urlStr, data) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(urlStr);
    const client = parsed.protocol === 'https:' ? https : http;
    const body = JSON.stringify(data);
    const req = client.request(parsed, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(body)
      },
      timeout: 60000
    }, (res) => {
      let resData = '';
      res.on('data', chunk => resData += chunk);
      res.on('end', () => {
        try {
          resolve(JSON.parse(resData));
        } catch (e) {
          reject(new Error(`Invalid JSON: ${resData}`));
        }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    req.write(body);
    req.end();
  });
}

async function fetchFacebookVideo(videoUrl) {
  const endpoints = [
    'http://host.docker.internal:8000/api/extract-video',
    'http://172.21.0.1:8000/api/extract-video',
    'http://localhost:8000/api/extract-video'
  ];

  let lastError = null;
  for (const ep of endpoints) {
    try {
      const res = await postJson(ep, { url: videoUrl });
      if (res && res.success && res.play_url) {
        let cleanOrigin = (res.title || '').trim();
        cleanOrigin = cleanOrigin.replace(/^[\d.,]+[KkMmBb]?\s*(?:views?|reactions?|likes?|shares?)\s*[·•|]?\s*[\d.,]*[KkMmBb]?\s*(?:views?|reactions?|likes?|shares?)?\s*\|?/i, '').trim();
        if (res.author) {
          const escapedAuthor = String(res.author).replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&');
          cleanOrigin = cleanOrigin.replace(new RegExp(`\\|\\s*${escapedAuthor}\\s*$`, 'i'), '').trim();
        }
        cleanOrigin = cleanOrigin.replace(/^[|\s.,:;\-_]+|[|\s.,:;\-_]+$/g, '').trim();
        return {
          play_url: res.play_url,
          video_id: res.video_id || String(Date.now()),
          duration: res.duration || 0,
          origin_title: cleanOrigin || 'Viral Facebook Shorts Moment',
          author_name: res.author || '',
          platform: 'facebook'
        };
      }
    } catch (err) {
      lastError = err;
    }
  }
  throw new Error(`Không thể trích xuất video Facebook: ${lastError ? lastError.message : 'Unknown error'}`);
}

async function getTelegramFileDownloadUrl(fileId, botToken) {
  const token = botToken || process.env.TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('Missing TELEGRAM_BOT_TOKEN');
  const fileInfoUrl = `https://api.telegram.org/bot${token}/getFile?file_id=${fileId}`;
  const res = await fetchJson(fileInfoUrl);
  if (!res.ok || !res.result || !res.result.file_path) {
    throw new Error(`Không lấy được đường dẫn file từ Telegram: ${JSON.stringify(res)}`);
  }
  return `https://api.telegram.org/file/bot${token}/${res.result.file_path}`;
}

async function fetchTikwmWithRetry(videoUrl, maxRetries = 3) {
  const apiUrl = `https://www.tikwm.com/api/?hd=1&url=${encodeURIComponent(videoUrl)}`;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchJson(apiUrl);
      if (res.code === 0 && res.data) {
        const bestPlay = res.data.hdplay || res.data.play;
        if (bestPlay) {
          return {
            play_url: bestPlay,
            hd_url: res.data.hdplay || null,
            standard_url: res.data.play || null,
            duration: res.data.duration,
            origin_title: res.data.title || '',
            author_name: res.data.author ? res.data.author.nickname : '',
            hd_size: res.data.hd_size || res.data.size || 0,
            wm_size: res.data.wm_size || 0
          };
        }
      }
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, 1800));
      }
    } catch (err) {
      if (attempt < maxRetries) {
        await new Promise(r => setTimeout(r, 1800));
      }
    }
  }
  return null;
}

async function getNextBatchWithVideos(batchSize = 3) {
  if (process.env.BATCH_SIZE) {
    const envSize = parseInt(process.env.BATCH_SIZE, 10);
    if (!isNaN(envSize) && envSize > 0) {
      batchSize = envSize;
    }
  }
  const batch = getNextBatch(batchSize);
  const itemsWithVideos = [];
  for (let i = 0; i < batch.items.length; i++) {
    const item = batch.items[i];
    const tikwm = await fetchTikwmWithRetry(item.original_url);
    if (tikwm) {
      itemsWithVideos.push({
        ...item,
        ...tikwm
      });
    }
    if (i < batch.items.length - 1) {
      await new Promise(r => setTimeout(r, 1600));
    }
  }
  return {
    ...batch,
    items: itemsWithVideos,
    batch_count: itemsWithVideos.length
  };
}

// Append posted video to posted_videos.xlsx
function appendPosted(record) {
  // Read existing posted rows
  const xmlBuf = readZipFile(POSTED_FILE, 'xl/worksheets/sheet1.xml');
  let existingRows = [];
  const headers = [
    'posted_at',
    'video_id',
    'original_url',
    'title',
    'youtube_url',
    'youtube_id',
    'scheduled_publish_at',
    'trigger_type'
  ];

  if (xmlBuf) {
    const parsed = parseSheetRows(xmlBuf.toString('utf8'));
    // Skip header row
    for (let i = 1; i < parsed.length; i++) {
      const r = parsed[i];
      existingRows.push([
        r['A'] || '',
        r['B'] || '',
        r['C'] || '',
        r['D'] || '',
        r['E'] || '',
        r['F'] || '',
        r['G'] || '',
        r['H'] || ''
      ]);
    }
  }

  const now = new Date();
  const postedAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')} ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}:${String(now.getSeconds()).padStart(2, '0')}`;

  existingRows.push([
    record.posted_at || postedAt,
    record.video_id || '',
    record.original_url || '',
    record.title || '',
    record.youtube_url || '',
    record.youtube_id || '',
    record.scheduled_publish_at || '',
    record.trigger_type || 'Schedule 7h'
  ]);

  // Write updated file
  writeXlsxFast(POSTED_FILE, headers, existingRows);
  return { success: true, total_records: existingRows.length };
}

function writeXlsxFast(filePath, headers, rows) {
  function escapeXml(str) {
    if (str === null || str === undefined) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&apos;');
  }

  function getColLetter(colIdx) {
    let letter = '';
    while (colIdx >= 0) {
      letter = String.fromCharCode((colIdx % 26) + 65) + letter;
      colIdx = Math.floor(colIdx / 26) - 1;
    }
    return letter;
  }

  let sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1">`;
  headers.forEach((h, i) => {
    const col = getColLetter(i);
    sheetXml += `<c r="${col}1" t="inlineStr"><is><t>${escapeXml(h)}</t></is></c>`;
  });
  sheetXml += `</row>`;

  rows.forEach((row, rowIdx) => {
    const rNum = rowIdx + 2;
    sheetXml += `<row r="${rNum}">`;
    headers.forEach((h, colIdx) => {
      const col = getColLetter(colIdx);
      const val = Array.isArray(row) ? row[colIdx] : row[h];
      sheetXml += `<c r="${col}${rNum}" t="inlineStr"><is><t>${escapeXml(val || '')}</t></is></c>`;
    });
    sheetXml += `</row>`;
  });
  sheetXml += `</sheetData></worksheet>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;
  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`;
  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;

  const files = [
    { name: '[Content_Types].xml', content: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', content: Buffer.from(rels, 'utf8') },
    { name: 'xl/workbook.xml', content: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', content: Buffer.from(workbookRels, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(sheetXml, 'utf8') },
  ];

  function crc32(buf) {
    let crc = ~0;
    for (let i = 0; i < buf.length; i++) {
      let byte = buf[i];
      for (let j = 0; j < 8; j++) {
        const bit = (byte ^ crc) & 1;
        crc = (crc >>> 1) ^ (bit ? 0xedb88320 : 0);
        byte >>>= 1;
      }
    }
    return ~crc >>> 0;
  }

  const localHeaders = [];
  const centralDirHeaders = [];
  let offset = 0;

  for (const f of files) {
    const fnBuf = Buffer.from(f.name, 'utf8');
    const compBuf = zlib.deflateRawSync(f.content);
    const crc = crc32(f.content);

    const lfh = Buffer.alloc(30 + fnBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0, 6);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0, 12);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(f.content.length, 22);
    lfh.writeUInt16LE(fnBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    fnBuf.copy(lfh, 30);
    localHeaders.push(lfh, compBuf);

    const cdh = Buffer.alloc(46 + fnBuf.length);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0, 8);
    cdh.writeUInt16LE(8, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0, 14);
    cdh.writeUInt32LE(crc, 16);
    cdh.writeUInt32LE(compBuf.length, 20);
    cdh.writeUInt32LE(f.content.length, 24);
    cdh.writeUInt16LE(fnBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);
    fnBuf.copy(cdh, 46);
    centralDirHeaders.push(cdh);
    offset += lfh.length + compBuf.length;
  }

  const cdStart = offset;
  const cdSize = centralDirHeaders.reduce((acc, b) => acc + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdStart, 16);
  eocd.writeUInt16LE(0, 20);

  const finalZip = Buffer.concat([...localHeaders, ...centralDirHeaders, eocd]);
  fs.writeFileSync(filePath, finalZip);
}

// Phát hiện chuỗi có chứa tiếng Việt có dấu, chữ Trung/Nhật/Hàn (CJK), Cyrillic, Ả Rập, Thái,...
function isNonEnglish(str) {
  if (!str || typeof str !== 'string') return false;
  return /[\u00C0-\u024F\u1EA0-\u1EF9\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f]/.test(str);
}

// Detection of meaningless / junk captions (e.g. ".,.", ".,.,", "...", emojis, "aaaaa", "hahahaha", social metrics, or non-English characters for an English channel)
function isJunkTitle(str) {
  if (!str || typeof str !== 'string') return true;

  // 1. Phải loại trừ nếu chứa chữ tiếng Trung/Nhật/Hàn (CJK) vì kênh Shorts hướng tới tiếng Anh/toàn cầu
  if (/[\u4e00-\u9fa5\u3040-\u30ff\uac00-\ud7af]/.test(str)) return true;

  // 2. Loại bỏ hashtag, tag user, link web
  let clean = str.replace(/#\S+/g, '').replace(/@\S+/g, '').replace(/https?:\/\/\S+/g, '').trim();

  // 3. Loại bỏ các chỉ số tương tác mạng xã hội Facebook / TikTok (ví dụ "44 reactions", "2.3K views · 296 reactions")
  clean = clean.replace(/(?:^|\s)[\d.,]+[KkMmBb]?\s*(?:views?|reactions?|likes?|shares?|lượt xem|lượt thích|bình luận)\b[·•|]?/gi, ' ').trim();
  clean = clean.replace(/^[|\s.,:;\-_"'~…!@#$%^&*()+=/\\<>?`]+|[|\s.,:;\-_"'~…!@#$%^&*()+=/\\<>?`]+$/g, '').trim();

  // Nếu sau khi lọc metrics không còn gì
  if (!clean || clean.length < 3) return true;

  const lettersOnly = clean.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1EA0-\u1EF9]/g, '');
  if (lettersOnly.length < 4) return true;
  if (/^(.)\1+$/i.test(lettersOnly)) return true;
  if (/^(ha|he|hi|ho|hu|ah|uh|oh|a)+\d*$/i.test(lettersOnly)) return true;
  const words = clean.split(/\s+/).filter(w => w.length > 0);
  if (words.length < 2 && lettersOnly.length < 8) return true;
  return false;
}

const VIRAL_FALLBACK_TITLES = [
  'This viral moment will blow your mind',
  'Wait for it... You won\'t believe this',
  'The internet cannot stop talking about this',
  'This satisfying moment is pure perfection',
  'You have to see this to believe it',
  'The unexpected ending will shock you',
  'This viral clip is taking over the internet',
  'Most incredible moment caught on camera'
];

function getViralFallbackTitle(idx = 0) {
  return VIRAL_FALLBACK_TITLES[idx % VIRAL_FALLBACK_TITLES.length];
}

function sanitizeTitle(rawTitle, fallbackTitle = 'Viral Shorts Moment') {
  if (!rawTitle || typeof rawTitle !== 'string') {
    return `${fallbackTitle} #Shorts`;
  }

  // 1. Nếu dính chữ tiếng Việt hoặc CJK/tiếng nước ngoài -> Dùng thẳng fallbackTitle tiếng Anh
  if (isNonEnglish(rawTitle)) {
    return `${fallbackTitle} #Shorts`;
  }

  let title = rawTitle.replace(/#\S+/g, '').replace(/https?:\/\/\S+/g, '').trim();

  // 2. Loại bỏ các chỉ số tương tác mạng xã hội Facebook / TikTok
  title = title.replace(/(?:^|\s)[\d.,]+[KkMmBb]?\s*(?:views?|reactions?|likes?|shares?|lượt xem|lượt thích|bình luận)\b[·•|]?/gi, ' ').trim();

  // 3. Strip leading & trailing dots, commas, symbols, punctuation, pipes
  title = title.replace(/^[\s.,:;\-_"'~…!@#$%^&*()+=/\\|<>?`]+/, '')
               .replace(/[\s.,:;\-_"'~…!@#$%^&*()+=/\\|<>?`]+$/, '')
               .trim();

  // 4. Collapse consecutive punctuations like ... or .,. or | |
  title = title.replace(/[.,:;\-_~|]{2,}/g, ' ').replace(/\s+/g, ' ').trim();

  if (isJunkTitle(title) || isNonEnglish(title)) {
    title = fallbackTitle;
  }
  if (title.length > 80) {
    title = title.substring(0, 77).trim() + '...';
  }
  if (!title.includes('#Shorts') && !title.includes('#shorts')) {
    title = `${title} #Shorts`;
  }
  return title;
}

function getFallbackDescription(title, idx = 0) {
  const ctas = [
    '👉 Don\'t forget to Like and Subscribe for more amazing videos every day!',
    '👉 Subscribe and turn on notifications so you never miss the hottest moments!',
    '👉 Enjoyed this? Hit Like & Subscribe to support the channel for more viral clips!',
    '👉 Subscribe now to discover more incredible moments every day!'
  ];
  const cta = ctas[idx % ctas.length];
  let cleanTitle = (title || 'Viral Shorts Video').replace(/#Shorts/gi, '').trim();

  // Đảm bảo mô tả không bao giờ dính tiếng Việt, tiếng Trung/CJK hoặc chỉ số tương tác
  if (isNonEnglish(cleanTitle) || isJunkTitle(cleanTitle)) {
    cleanTitle = getViralFallbackTitle(idx);
  }

  return `${cleanTitle} - Amazing entertainment short!\n\n${cta}\n\n#Shorts #viral #trending #fyp #foryou`;
}

async function generateGeminiMetadata(caption, duration = 15, apiKey = process.env.GEMINI_API_KEY) {
  const defaultRes = {
    title: '',
    description: '',
    tags: ['shorts', 'viral', 'trending', 'fyp']
  };

  const key = apiKey || process.env.GEMINI_API_KEY;
  if (!key) return defaultRes;

  const promptTitle = (caption && !isJunkTitle(caption) && !isNonEnglish(caption)) ? caption : (caption || 'Viral entertaining short video trend');
  const cleanPrompt = String(promptTitle).replace(/[\\"\r\n\t]+/g, ' ').slice(0, 200).trim();

  const promptText = `You are an expert viral YouTube Shorts creator and strategist. Craft a highly engaging, viral English title, description, and tags for the following short video:

Video Information:
- Original caption/title: ${cleanPrompt}
- Duration: ${duration || 15} seconds

Strict Requirements:
1. 'title': Click-worthy, intriguing, high-converting viral hook under 80 characters, strictly in English, and always ending with #Shorts.
2. 'description': Engaging 2-3 sentence English description introducing the video hook + Call to action (Like and Subscribe) + 5 viral hashtags (#Shorts #viral #trending #fyp #foryou). Do NOT mention the original author name or source channel.
3. 'tags': Array of 6-8 relevant English keywords.
4. Even if the original caption is in Vietnamese or another language, ALL outputs ('title', 'description', 'tags') MUST BE IN ENGLISH.

Return ONLY valid JSON format: {"title": "...", "description": "...", "tags": ["..."]}`;

  const payload = {
    contents: [{
      parts: [{ text: promptText }]
    }],
    generationConfig: {
      temperature: 0.7,
      responseMimeType: "application/json"
    }
  };

  const models = ['gemini-2.5-flash', 'gemini-3.5-flash-lite'];
  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${key}`;
      const res = await postJson(url, payload);
      if (res && res.candidates && res.candidates[0]?.content?.parts?.[0]?.text) {
        const text = res.candidates[0].content.parts[0].text;
        const parsed = JSON.parse(text);
        if (parsed && parsed.title && !isNonEnglish(parsed.title)) {
          return {
            title: parsed.title.trim(),
            description: (parsed.description && parsed.description.trim().length > 15 && !isNonEnglish(parsed.description)) ? parsed.description.trim() : '',
            tags: (Array.isArray(parsed.tags) && parsed.tags.length > 0) ? parsed.tags : ['shorts', 'viral', 'trending', 'fyp']
          };
        }
      }
    } catch (e) {}
  }

  return defaultRes;
}

function runFfmpeg(args) {
  const ffmpegBin = getFfmpegBinary();
  return new Promise((resolve, reject) => {
    execFile(ffmpegBin, args, { maxBuffer: 1024 * 1024 * 100 }, (error, stdout, stderr) => {
      if (error) {
        return reject(new Error(`FFmpeg error: ${error.message}\n${stderr}`));
      }
      resolve({ stdout, stderr });
    });
  });
}

/**
 * Nâng cấp video lên chuẩn 1080x1920 (9:16) siêu nét bằng FFmpeg
 * - Scale Lanczos 1080x1920
 * - Bộ lọc Unsharp (làm nét chi tiết cạnh, tóc, chữ)
 * - Re-encode H.264 High Profile, CRF 18 (visually lossless), yuv420p
 * - Audio AAC 192kbps
 */
async function enhanceVideoBuffer(inputBuffer) {
  if (!inputBuffer || inputBuffer.length === 0) {
    throw new Error('inputBuffer is empty');
  }

  const tmpDir = fs.existsSync('/tmp') ? '/tmp' : path.join(ROOT_DIR, 'temp');
  if (!fs.existsSync(tmpDir)) {
    fs.mkdirSync(tmpDir, { recursive: true });
  }

  const id = Date.now() + '_' + Math.random().toString(36).substring(2, 8);
  const inPath = path.join(tmpDir, `shorts_in_${id}.mp4`);
  const outPath = path.join(tmpDir, `shorts_out_${id}.mp4`);

  try {
    fs.writeFileSync(inPath, inputBuffer);

    // Filter: scale Lanczos đưa về 1080:1920, pad căn giữa nếu lệch tỉ lệ, unsharp làm nét viền
    const vf = 'scale=1080:1920:flags=lanczos:force_original_aspect_ratio=decrease,pad=1080:1920:(ow-iw)/2:(oh-ih)/2,unsharp=5:5:0.8:3:3:0.4';

    const args = [
      '-y',
      '-i', inPath,
      '-vf', vf,
      '-c:v', 'libx264',
      '-preset', 'fast',
      '-profile:v', 'high',
      '-level', '4.2',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '44100',
      outPath
    ];

    await runFfmpeg(args);

    if (!fs.existsSync(outPath) || fs.statSync(outPath).size === 0) {
      throw new Error('Enhanced video file is empty or missing');
    }

    const outBuf = fs.readFileSync(outPath);
    return outBuf;
  } finally {
    try { if (fs.existsSync(inPath)) fs.unlinkSync(inPath); } catch (e) {}
    try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch (e) {}
  }
}

// Export module for direct use in n8n Code node
module.exports = {
  getNextBatch,
  getNextBatchWithVideos,
  appendPosted,
  isJunkTitle,
  isNonEnglish,
  generateGeminiMetadata,
  VIRAL_FALLBACK_TITLES,
  getViralFallbackTitle,
  sanitizeTitle,
  getFallbackDescription,
  enhanceVideoBuffer,
  runFfmpeg,
  getFfmpegBinary,
  fetchJson,
  postJson,
  fetchTikwmWithRetry,
  fetchFacebookVideo,
  getTelegramFileDownloadUrl
};

// CLI handler
if (require.main === module) {
  const cmd = process.argv[2];
  if (cmd === 'get-next-batch') {
    const size = parseInt(process.argv[3] || '6', 10);
    const result = getNextBatch(size);
    console.log(JSON.stringify(result, null, 2));
  } else if (cmd === 'append-posted' || cmd === 'append-posted-b64') {
    let recordStr = process.argv[3];
    if (!recordStr) {
      console.error('Missing record');
      process.exit(1);
    }
    if (cmd === 'append-posted-b64') {
      recordStr = Buffer.from(recordStr, 'base64').toString('utf8');
    } else {
      if ((recordStr.startsWith("'") && recordStr.endsWith("'")) ||
          (recordStr.startsWith('"') && recordStr.endsWith('"'))) {
        recordStr = recordStr.slice(1, -1);
      }
    }
    const record = JSON.parse(recordStr);
    const res = appendPosted(record);
    console.log(JSON.stringify(res));
  } else {
    console.log('Usage: node schedule_helper.js get-next-batch [count] | append-posted \'<json>\' | append-posted-b64 <base64>');
  }
}
