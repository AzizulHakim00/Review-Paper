const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const relationships = 'http://schemas.openxmlformats.org/package/2006/relationships';
const xmlHead = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const encoder = new TextEncoder();
const mime = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

function xml(value) {
  return String(value ?? '').replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '')
    .replace(/[&<>"']/g, value => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[value]);
}

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let crc = index;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  return crc;
});

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const octet of bytes) crc = (crc >>> 8) ^ crcTable[(crc ^ octet) & 0xff];
  return (crc ^ 0xffffffff) >>> 0;
}

export function packDocx(entries) {
  const files = [];
  const directory = [];
  let offset = 0;
  let centralSize = 0;
  for (const [filename, data] of entries) {
    const name = encoder.encode(filename);
    const body = typeof data === 'string' ? encoder.encode(data) : data;
    const crc = crc32(body);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true);
    local.setUint16(12, 33, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, body.length, true);
    local.setUint32(22, body.length, true);
    local.setUint16(26, name.length, true);
    files.push(local.buffer, name, body);

    const central = new DataView(new ArrayBuffer(46));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, 20, true);
    central.setUint16(6, 20, true);
    central.setUint16(8, 0x0800, true);
    central.setUint16(14, 33, true);
    central.setUint32(16, crc, true);
    central.setUint32(20, body.length, true);
    central.setUint32(24, body.length, true);
    central.setUint16(28, name.length, true);
    central.setUint32(42, offset, true);
    directory.push(central.buffer, name);
    offset += 30 + name.length + body.length;
    centralSize += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...files, ...directory, end.buffer], { type: mime });
}

function style(id, name, size, bold = false, after = 100, before = 0, heading = false, level = -1) {
  return `<w:style w:type="paragraph" w:styleId="${id}"${id === 'Normal' ? ' w:default="1"' : ''}><w:name w:val="${name}"/><w:qFormat/><w:pPr>${heading ? '<w:keepNext/><w:keepLines/>' : ''}<w:spacing w:before="${before}" w:after="${after}"/>${level >= 0 ? `<w:outlineLvl w:val="${level}"/>` : ''}</w:pPr><w:rPr><w:sz w:val="${size}"/><w:szCs w:val="${size}"/>${bold ? '<w:b/>' : ''}</w:rPr></w:style>`;
}
const styles = xmlHead + `<w:styles xmlns:w="${word}"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>${style('Normal', 'Normal', 24)}${style('Title', 'Title', 38, true, 260, 0, true)}${style('Heading1', 'heading 1', 29, true, 100, 220, true, 0)}${style('Heading2', 'heading 2', 26, true, 100, 160, true, 1)}${style('Heading3', 'heading 3', 24, true, 80, 130, true, 2)}${style('Caption', 'caption', 21)}${style('Quote', 'Quote', 22)}</w:styles>`;

const listLevels = format => Array.from({ length: 9 }, (_, depth) => {
  const offset = 396 * (depth + 1);
  const marker = format === 'bullet' ? '•' : '%' + (depth + 1) + '.';
  return `<w:lvl w:ilvl="${depth}"><w:start w:val="1"/><w:numFmt w:val="${format}"/><w:lvlText w:val="${marker}"/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="${offset}"/></w:tabs><w:ind w:left="${offset}" w:hanging="252"/></w:pPr></w:lvl>`;
}).join('');

function paragraph(body, { styleId = '', numbering, center = false } = {}) {
  const properties = (styleId ? `<w:pStyle w:val="${styleId}"/>` : '') +
    (numbering ? `<w:numPr><w:ilvl w:val="${numbering.depth}"/><w:numId w:val="${numbering.id}"/></w:numPr>` : '') +
    (center ? '<w:jc w:val="center"/>' : '');
  return `<w:p>${properties ? '<w:pPr>' + properties + '</w:pPr>' : ''}${body}</w:p>`;
}

function run(body, props = '') {
  return `<w:r>${props ? '<w:rPr>' + props + '</w:rPr>' : ''}${body}</w:r>`;
}

function words(value, props = '') {
  return run(String(value).split(/\r\n?|\n/).map(line => `<w:t xml:space="preserve">${xml(line)}</w:t>`).join('<w:br/>'), props);
}

function safeExternal(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' || url.protocol === 'http:') return url.href;
  } catch {}
  return '';
}

const runStyle = {
  B: '<w:b/>', STRONG: '<w:b/>', I: '<w:i/>', EM: '<w:i/>', U: '<w:u w:val="single"/>',
  S: '<w:strike/>', SUP: '<w:vertAlign w:val="superscript"/>', SUB: '<w:vertAlign w:val="subscript"/>'
};
const blockTags = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'OL', 'UL', 'BLOCKQUOTE', 'PRE', 'FIGURE', 'FIGCAPTION', 'TABLE', 'HR']);
const headingStyles = { H1: 'Heading1', H2: 'Heading1', H3: 'Heading2', H4: 'Heading3', FIGCAPTION: 'Caption', BLOCKQUOTE: 'Quote' };

async function bitmapImage(image) {
  const source = new URL(image.getAttribute('src'), location.origin);
  if (source.origin !== location.origin || !/^\/media\/[a-z0-9-]+$/i.test(source.pathname)) throw new Error('A figure is outside the manuscript media library.');
  const response = await fetch(source, { credentials: 'same-origin' });
  if (!response.ok) throw new Error('A manuscript figure could not be downloaded.');
  const file = await response.blob();
  const bitmap = await createImageBitmap(file);
  try {
    const width = bitmap.width;
    const height = bitmap.height;
    if (file.type === 'image/png' || file.type === 'image/jpeg') {
      return { width, height, bytes: new Uint8Array(await file.arrayBuffer()), extension: file.type === 'image/png' ? 'png' : 'jpg' };
    }
    const canvas = document.createElement('canvas');
    const ratio = Math.min(1, 2400 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const png = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error('Word could not embed one of the figures.');
    return { width, height, bytes: new Uint8Array(await png.arrayBuffer()), extension: 'png' };
  } finally {
    bitmap.close();
  }
}

function drawing(image, record, sequence) {
  const scale = Math.min(9525, 5900000 / record.width, 6500000 / record.height);
  const cx = Math.round(scale * record.width);
  const cy = Math.round(scale * record.height);
  const alt = xml(image.getAttribute('alt') || 'Research figure');
  const extent = `<a:ext cx="${cx}" cy="${cy}"/>`;
  return run(`<w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${sequence}" name="Figure ${sequence}" descr="${alt}"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="${alt}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${record.relation}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/>${extent}</a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing>`);
}

export async function manuscriptDocx(title, html, loadImage = bitmapImage) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const relations = [
    ['rIdStyles', 'styles', 'styles.xml', ''],
    ['rIdNumbering', 'numbering', 'numbering.xml', '']
  ];
  const imageBySource = new Map();
  for (const image of template.content.querySelectorAll('img')) {
    const key = image.getAttribute('src');
    if (imageBySource.has(key)) continue;
    const loaded = await loadImage(image);
    const index = imageBySource.size + 1;
    const relation = 'rIdImage' + index;
    const file = `media/figure-${index}.${loaded.extension}`;
    imageBySource.set(key, { ...loaded, relation, file });
    relations.push([relation, 'image', file, '']);
  }

  let listSequence = 0;
  let drawingSequence = 0;
  const listFormats = [];
  function inline(node, props = '') {
    if (node.nodeType === 3) return words(node.data, props);
    if (node.tagName === 'BR') return run('<w:br/>');
    if (node.tagName === 'IMG') return drawing(node, imageBySource.get(node.getAttribute('src')), ++drawingSequence);
    if (node.tagName === 'A') {
      const url = safeExternal(node.getAttribute('href'));
      if (url) {
        const relation = 'rIdLink' + relations.length;
        relations.push([relation, 'hyperlink', url, 'External']);
        const link = [...node.childNodes].map(child => inline(child, props + '<w:color w:val="235687"/><w:u w:val="single"/>')).join('');
        return `<w:hyperlink r:id="${relation}">${link}</w:hyperlink>`;
      }
    }
    const format = props + (runStyle[node.tagName] || '');
    return [...node.childNodes].map(child => inline(child, format)).join('');
  }

  function group(children, format = {}) {
    let sections = '';
    let text = '';
    const flush = () => {
      if (text) sections += paragraph(text, format);
      text = '';
    };
    for (const node of children) {
      if (blockTags.has(node.tagName) || node.tagName === 'IMG') {
        flush();
        sections += block(node);
      } else if (node.nodeType === 3 && !node.data.trim() && !text) {
        continue;
      } else {
        text += inline(node);
      }
    }
    flush();
    return sections;
  }

  function list(node, depth = 0, currentId = null) {
    const id = currentId || ++listSequence;
    if (!currentId) listFormats.push([id, node.tagName === 'OL' ? 1 : 0]);
    return [...node.children].filter(child => child.tagName === 'LI').map(item => {
      const content = [];
      const nested = [];
      for (const child of item.childNodes) {
        if (child.tagName === 'OL' || child.tagName === 'UL') nested.push(child);
        else content.push(child);
      }
      const marker = paragraph(content.map(child => inline(child)).join(''), { numbering: { id, depth: Math.min(depth, 8) } });
      return marker + nested.map(child => list(child, depth + 1, child.tagName === node.tagName ? id : null)).join('');
    }).join('');
  }

  function table(node) {
    const rows = [...node.querySelectorAll('tr')];
    const columns = Math.max(0, ...rows.map(row => row.cells.length));
    if (!columns) return '';
    const col = Math.floor(9360 / columns);
    const grid = '<w:tblGrid>' + Array.from({ length: columns }, () => `<w:gridCol w:w="${col}"/>`).join('') + '</w:tblGrid>';
    const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(side => `<w:${side} w:val="single" w:sz="4" w:color="CDD4DD"/>`).join('');
    const body = rows.map((row, index) => {
      const header = index === 0 && [...row.cells].every(cell => cell.tagName === 'TH');
      const cells = Array.from({ length: columns }, (_, cellIndex) => {
        const cell = row.cells[cellIndex];
        const content = cell ? group(cell.childNodes) : '';
        return `<w:tc><w:tcPr><w:tcW w:w="${col}" w:type="dxa"/>${header ? '<w:shd w:fill="E9EEF6"/>' : ''}</w:tcPr>${content || '<w:p/>'}</w:tc>`;
      }).join('');
      return `<w:tr>${header ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${cells}</w:tr>`;
    }).join('');
    return `<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr>${grid}${body}</w:tbl>`;
  }

  function block(node) {
    if (node.tagName === 'OL' || node.tagName === 'UL') return list(node);
    if (node.tagName === 'TABLE') return table(node);
    if (node.tagName === 'IMG') return paragraph(inline(node), { center: true });
    if (node.tagName === 'HR') return '<w:p/>';
    const content = [...node.childNodes];
    if (content.some(child => blockTags.has(child.tagName) || child.tagName === 'IMG')) {
      return group(content, { styleId: headingStyles[node.tagName] });
    }
    return paragraph(content.map(child => inline(child)).join(''), { styleId: headingStyles[node.tagName] });
  }

  const body = paragraph(words(title), { styleId: 'Title' }) + group(template.content.childNodes);
  const rels = xmlHead + `<Relationships xmlns="${relationships}">` + relations.map(([id, type, target, mode]) =>
    `<Relationship Id="${id}" Type="${office}/${type}" Target="${xml(target)}"${mode ? ` TargetMode="${mode}"` : ''}/>`
  ).join('') + '</Relationships>';
  const numbering = xmlHead + `<w:numbering xmlns:w="${word}"><w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="multilevel"/>${listLevels('bullet')}</w:abstractNum><w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="multilevel"/>${listLevels('decimal')}</w:abstractNum>` +
    listFormats.map(([id, format]) => `<w:num w:numId="${id}"><w:abstractNumId w:val="${format}"/></w:num>`).join('') + '</w:numbering>';
  const documentXml = xmlHead + `<w:document xmlns:w="${word}" xmlns:r="${office}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  return packDocx([
    ['[Content_Types].xml', xmlHead + `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="${mime.replace('.document', '.document.main+xml')}"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>`],
    ['_rels/.rels', xmlHead + `<Relationships xmlns="${relationships}"><Relationship Id="rId1" Type="${office}/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/document.xml', documentXml],
    ['word/styles.xml', styles],
    ['word/numbering.xml', numbering],
    ['word/_rels/document.xml.rels', rels],
    ...[...imageBySource.values()].map(item => ['word/' + item.file, item.bytes])
  ]);
}
