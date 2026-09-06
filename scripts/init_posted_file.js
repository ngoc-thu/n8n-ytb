const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

// Minimal XLSX generator with zero dependencies (uses Node.js built-in zlib)
function createXlsx(filePath, headers, rows = []) {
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

  // Build sheet1.xml
  let sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1">`;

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
      const val = row[h] !== undefined ? row[h] : (Array.isArray(row) ? row[colIdx] : '');
      sheetXml += `<c r="${col}${rNum}" t="inlineStr"><is><t>${escapeXml(val)}</t></is></c>`;
    });
    sheetXml += `</row>`;
  });

  sheetXml += `
  </sheetData>
</worksheet>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="Sheet1" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>`;

  // Create zip file
  const files = [
    { name: '[Content_Types].xml', content: Buffer.from(contentTypes, 'utf8') },
    { name: '_rels/.rels', content: Buffer.from(rels, 'utf8') },
    { name: 'xl/workbook.xml', content: Buffer.from(workbookXml, 'utf8') },
    { name: 'xl/_rels/workbook.xml.rels', content: Buffer.from(workbookRels, 'utf8') },
    { name: 'xl/worksheets/sheet1.xml', content: Buffer.from(sheetXml, 'utf8') },
  ];

  // Simple zip packer
  const localHeaders = [];
  const centralDirHeaders = [];
  let offset = 0;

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

  for (const f of files) {
    const fnBuf = Buffer.from(f.name, 'utf8');
    const compBuf = zlib.deflateRawSync(f.content);
    const crc = crc32(f.content);

    // Local file header
    const lfh = Buffer.alloc(30 + fnBuf.length);
    lfh.writeUInt32LE(0x04034b50, 0); // signature
    lfh.writeUInt16LE(20, 4); // version needed
    lfh.writeUInt16LE(0, 6); // flags
    lfh.writeUInt16LE(8, 8); // compression method (deflate)
    lfh.writeUInt16LE(0, 10); // time
    lfh.writeUInt16LE(0, 12); // date
    lfh.writeUInt32LE(crc, 14); // crc32
    lfh.writeUInt32LE(compBuf.length, 18); // comp size
    lfh.writeUInt32LE(f.content.length, 22); // uncomp size
    lfh.writeUInt16LE(fnBuf.length, 26); // filename length
    lfh.writeUInt16LE(0, 28); // extra length
    fnBuf.copy(lfh, 30);

    localHeaders.push(lfh, compBuf);

    // Central directory header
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

  // End of central directory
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
  console.log(`Successfully created XLSX file: ${filePath}`);
}

const targetPath = path.join(__dirname, '..', 'posted_videos.xlsx');
if (!fs.existsSync(targetPath)) {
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
  createXlsx(targetPath, headers);
} else {
  console.log('posted_videos.xlsx already exists, skipping creation.');
}
