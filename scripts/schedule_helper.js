const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT_DIR = path.resolve(__dirname, '..');
const POSTED_FILE = process.env.POSTED_FILE_PATH || path.join(ROOT_DIR, 'posted_videos.xlsx');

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
  if (lastScheduledDate) {
    const lastVn = new Date(lastScheduledDate.getTime() + (7 * 60 + lastScheduledDate.getTimezoneOffset()) * 60000);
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
      unpostedCandidates.push({
        video_id: idKey,
        original_url: vUrl,
        raw_title: row['D'] || row['C'] || '',
        account: row['B'] || '',
        likes: row['E'] || '0',
        views: row['F'] || '0',
        published_at: pubAt,
        rowIndex: i
      });
    }
  }

  // Sắp xếp ưu tiên video cũ nhất trước
  unpostedCandidates.sort((a, b) => {
    if (a.published_at && b.published_at) {
      const timeA = new Date(a.published_at).getTime();
      const timeB = new Date(b.published_at).getTime();
      if (!isNaN(timeA) && !isNaN(timeB) && timeA !== timeB) {
        return timeA - timeB; // Cũ nhất trước
      }
    }
    return b.rowIndex - a.rowIndex; // Cuối bảng tính là video cũ hơn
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

async function fetchTikwmWithRetry(videoUrl, maxRetries = 3) {
  const apiUrl = `https://www.tikwm.com/api/?url=${encodeURIComponent(videoUrl)}`;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchJson(apiUrl);
      if (res.code === 0 && res.data && res.data.play) {
        return {
          play_url: res.data.play,
          duration: res.data.duration,
          origin_title: res.data.title || '',
          author_name: res.data.author ? res.data.author.nickname : ''
        };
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

// Detection of meaningless / junk captions (e.g. ".,.", ".,.,", "...", emojis, "aaaaa", "hahahaha")
function isJunkTitle(str) {
  if (!str || typeof str !== 'string') return true;
  let clean = str.replace(/#\S+/g, '').replace(/@\S+/g, '').replace(/https?:\/\/\S+/g, '').trim();
  const lettersOnly = clean.replace(/[^a-zA-Z0-9\u00C0-\u024F\u1EA0-\u1EF9]/g, '');
  if (lettersOnly.length < 4) return true;
  if (/^(.)\1+$/i.test(lettersOnly)) return true;
  if (/^(ha|he|hi|ho|hu|ah|uh|oh|a)+\d*$/i.test(lettersOnly)) return true;
  const words = clean.split(/\s+/).filter(w => w.length > 0);
  if (words.length < 2 && lettersOnly.length < 8) return true;
  return false;
}

const VIRAL_FALLBACK_TITLES = [
  'Khoảnh khắc triệu view khiến ai cũng ngỡ ngàng',
  'Xem ngay kẻo tiếc - Cực phẩm xu hướng hôm nay',
  'Đoạn video đang gây bão mạng xã hội',
  'Khoảnh khắc siêu cuốn xem đi xem lại không chán',
  'Cực phẩm Shorts hôm nay bạn nhất định phải xem',
  'Cái kết bất ngờ khiến bạn không thể rời mắt',
  'Video triệu view đỉnh chóp trên mạng xã hội',
  'Cực phẩm visual khiến tim bạn tan chảy'
];

function getViralFallbackTitle(idx = 0) {
  return VIRAL_FALLBACK_TITLES[idx % VIRAL_FALLBACK_TITLES.length];
}

function sanitizeTitle(rawTitle, fallbackTitle = 'Video Shorts cực hay') {
  if (!rawTitle || typeof rawTitle !== 'string') {
    return `${fallbackTitle} #Shorts`;
  }
  let title = rawTitle.replace(/#\S+/g, '').replace(/https?:\/\/\S+/g, '').trim();
  // Strip leading & trailing dots, commas, symbols, punctuation
  title = title.replace(/^[\s.,:;\-_"'~…!@#$%^&*()+=/\\|<>?`]+/, '')
               .replace(/[\s.,:;\-_"'~…!@#$%^&*()+=/\\|<>?`]+$/, '')
               .trim();
  // Collapse consecutive punctuations like ... or .,.
  title = title.replace(/[.,:;\-_~]{2,}/g, ' ').replace(/\s+/g, ' ').trim();
  if (isJunkTitle(title)) {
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
    '👉 Đừng quên bấm Like và Đăng ký kênh để đón xem thêm nhiều video hấp dẫn mỗi ngày nhé!',
    '👉 Bấm Đăng ký kênh và bật chuông thông báo để không bỏ lỡ những video cực hot tiếp theo nha!',
    '👉 Thấy hay hãy nhấn Like & Đăng ký kênh để ủng hộ mình ra thêm nhiều video triệu view nữa nhé!',
    '👉 Đăng ký kênh ngay hôm nay để cùng khám phá thêm nhiều khoảnh khắc đỉnh cao nhé!'
  ];
  const cta = ctas[idx % ctas.length];
  const cleanTitle = (title || 'Video Shorts cực hay').replace(/#Shorts/gi, '').trim();
  return `${cleanTitle} - Video ngắn giải trí cực cuốn!\n\n${cta}\n\n#Shorts #xuhuong #trend #viral #fyp`;
}

// Export module for direct use in n8n Code node
module.exports = {
  getNextBatch,
  getNextBatchWithVideos,
  appendPosted,
  isJunkTitle,
  VIRAL_FALLBACK_TITLES,
  getViralFallbackTitle,
  sanitizeTitle,
  getFallbackDescription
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
