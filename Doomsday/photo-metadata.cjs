"use strict";

function validDate(yearText, monthText, dayText) {
  const year = Number(yearText);
  const month = Number(monthText);
  const day = Number(dayText);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year
    || date.getUTCMonth() !== month - 1
    || date.getUTCDate() !== day
  ) return null;
  return `${yearText}-${monthText}-${dayText}`;
}

function parseExifDate(value) {
  const match = typeof value === "string" && value.match(/^(\d{4}):(\d{2}):(\d{2})[ T]/);
  return match ? validDate(match[1], match[2], match[3]) : null;
}

function parseXmpDate(value) {
  const match = typeof value === "string" && value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return match ? validDate(match[1], match[2], match[3]) : null;
}

function findXmpDate(xml) {
  const names = ["DateTimeOriginal", "CreateDate", "DateCreated", "DateTimeDigitized"];
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const attribute = new RegExp(`(?:exif|xmp|photoshop):${escaped}\\s*=\\s*["']([^"']+)["']`, "i");
    const element = new RegExp(`<(?:(?:exif|xmp|photoshop):)?${escaped}\\b[^>]*>([^<]+)<`, "i");
    const value = xml.match(attribute)?.[1] || xml.match(element)?.[1];
    const date = value && parseXmpDate(value.trim());
    if (date) return date;
  }
  return null;
}

function parseTiffMetadata(buffer, base, length) {
  const end = base + length;
  if (base < 0 || length < 8 || end > buffer.length) return null;
  const byteOrder = buffer.toString("ascii", base, base + 2);
  if (byteOrder !== "II" && byteOrder !== "MM") return null;
  const littleEndian = byteOrder === "II";
  const canRead = (offset, size) => offset >= base && offset + size <= end;
  const read16 = (offset) => {
    if (!canRead(offset, 2)) return null;
    return littleEndian ? buffer.readUInt16LE(offset) : buffer.readUInt16BE(offset);
  };
  const read32 = (offset) => {
    if (!canRead(offset, 4)) return null;
    return littleEndian ? buffer.readUInt32LE(offset) : buffer.readUInt32BE(offset);
  };
  if (read16(base + 2) !== 42) return null;

  function readIfd(relativeOffset) {
    if (!Number.isInteger(relativeOffset)) return null;
    const offset = base + relativeOffset;
    const count = read16(offset);
    if (count === null || count > 512 || !canRead(offset + 2, count * 12 + 4)) return null;
    const entries = new Map();
    for (let index = 0; index < count; index += 1) {
      const position = offset + 2 + index * 12;
      entries.set(read16(position), {
        type: read16(position + 2),
        count: read32(position + 4),
        valuePosition: position + 8
      });
    }
    return entries;
  }

  function readAscii(entry) {
    if (!entry || entry.type !== 2 || entry.count < 1 || entry.count > 128) return null;
    const relativeValueOffset = entry.count <= 4 ? null : read32(entry.valuePosition);
    const valueOffset = entry.count <= 4
      ? entry.valuePosition
      : relativeValueOffset === null ? null : base + relativeValueOffset;
    if (valueOffset === null || !canRead(valueOffset, entry.count)) return null;
    return buffer.toString("ascii", valueOffset, valueOffset + entry.count).replace(/\0.*$/, "").trim();
  }

  const ifd0Offset = read32(base + 4);
  const ifd0 = ifd0Offset === null ? null : readIfd(ifd0Offset);
  if (!ifd0) return null;
  const orientationEntry = ifd0.get(0x0112);
  const orientation = orientationEntry?.type === 3 && orientationEntry.count === 1
    ? read16(orientationEntry.valuePosition)
    : null;
  const pointer = ifd0.get(0x8769);
  const exifOffset = pointer?.type === 4 && pointer.count === 1
    ? read32(pointer.valuePosition)
    : null;
  const exifIfd = exifOffset === null ? null : readIfd(exifOffset);
  const candidates = [
    readAscii(exifIfd?.get(0x9003)),
    readAscii(exifIfd?.get(0x9004)),
    readAscii(ifd0.get(0x0132))
  ];
  for (const candidate of candidates) {
    const date = candidate && parseExifDate(candidate);
    if (date) return { captureDate: date, orientation };
  }
  return orientation ? { captureDate: null, orientation } : null;
}

function findJpegMetadata(buffer) {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return null;
  let offset = 2;
  let xmpDate = null;
  let metadata = null;
  while (offset + 4 <= buffer.length) {
    if (buffer[offset] !== 0xff) break;
    while (buffer[offset] === 0xff) offset += 1;
    if (offset >= buffer.length) break;
    const marker = buffer[offset];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 1;
      continue;
    }
    if (offset + 3 >= buffer.length) break;
    const segmentLength = buffer.readUInt16BE(offset + 1);
    if (segmentLength < 2 || offset + segmentLength + 1 > buffer.length) break;
    const dataOffset = offset + 3;
    const dataLength = segmentLength - 2;
    if (marker === 0xe1 && dataLength >= 6) {
      const identifier = buffer.toString("ascii", dataOffset, dataOffset + 6);
      if (identifier === "Exif\0\0") {
        const exifMetadata = parseTiffMetadata(buffer, dataOffset + 6, dataLength - 6);
        if (exifMetadata) metadata = { ...metadata, ...exifMetadata };
      } else if (buffer.toString("ascii", dataOffset, dataOffset + 29).startsWith("http://ns.adobe.com/xap/1.0/")) {
        xmpDate = findXmpDate(buffer.toString("utf8", dataOffset + 29, dataOffset + dataLength)) || xmpDate;
      }
    }
    offset += segmentLength + 1;
  }
  if (xmpDate) return { ...metadata, captureDate: xmpDate };
  return metadata;
}

function findPngMetadata(buffer) {
  if (buffer.length < 8 || buffer.toString("hex", 0, 8) !== "89504e470d0a1a0a") return null;
  let offset = 8;
  let metadata = null;
  while (offset + 12 <= buffer.length) {
    const chunkLength = buffer.readUInt32BE(offset);
    const dataOffset = offset + 8;
    if (chunkLength > buffer.length - dataOffset - 4) return null;
    const chunkType = buffer.toString("ascii", offset + 4, offset + 8);
    if (chunkType === "eXIf") {
      const exifMetadata = parseTiffMetadata(buffer, dataOffset, chunkLength);
      if (exifMetadata) metadata = { ...metadata, ...exifMetadata };
    } else if (chunkType === "iTXt") {
      const chunkEnd = dataOffset + chunkLength;
      const keywordEnd = buffer.indexOf(0, dataOffset);
      if (keywordEnd >= dataOffset && keywordEnd < chunkEnd && buffer.toString("ascii", dataOffset, keywordEnd) === "XML:com.adobe.xmp") {
        const languageEnd = buffer.indexOf(0, keywordEnd + 3);
        const translatedKeywordEnd = languageEnd >= 0 && languageEnd < chunkEnd
          ? buffer.indexOf(0, languageEnd + 1)
          : -1;
        const textOffset = translatedKeywordEnd + 1;
        if (translatedKeywordEnd >= 0 && textOffset <= chunkEnd) {
          const captureDate = findXmpDate(buffer.toString("utf8", textOffset, chunkEnd));
          if (captureDate) metadata = { ...metadata, captureDate };
        }
      }
    }
    offset = dataOffset + chunkLength + 4;
    if (chunkType === "IEND") break;
  }
  return metadata;
}

function findWebpMetadata(buffer) {
  if (buffer.length < 12 || buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WEBP") {
    return null;
  }
  const end = Math.min(buffer.length, 8 + buffer.readUInt32LE(4));
  let offset = 12;
  let metadata = null;
  while (offset + 8 <= end) {
    const chunkType = buffer.toString("ascii", offset, offset + 4);
    const chunkLength = buffer.readUInt32LE(offset + 4);
    const dataOffset = offset + 8;
    if (chunkLength > end - dataOffset) return null;
    if (chunkType === "EXIF") {
      let tiffOffset = dataOffset;
      let tiffLength = chunkLength;
      if (buffer.toString("ascii", tiffOffset, tiffOffset + 6) === "Exif\0\0") {
        tiffOffset += 6;
        tiffLength -= 6;
      }
      const exifMetadata = parseTiffMetadata(buffer, tiffOffset, tiffLength);
      if (exifMetadata) metadata = { ...metadata, ...exifMetadata };
    } else if (chunkType === "XMP ") {
      const captureDate = findXmpDate(buffer.toString("utf8", dataOffset, dataOffset + chunkLength));
      if (captureDate) metadata = { ...metadata, captureDate };
    }
    offset = dataOffset + chunkLength + (chunkLength % 2);
  }
  return metadata;
}

function extractPhotoMetadata(dataUrl) {
  if (typeof dataUrl !== "string") return null;
  const match = dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+=*)$/i);
  if (!match) return null;
  const buffer = Buffer.from(match[2], "base64");
  const type = match[1].toLowerCase();
  const metadata = type === "jpeg"
    ? findJpegMetadata(buffer)
    : type === "png"
      ? findPngMetadata(buffer)
      : findWebpMetadata(buffer);
  return metadata
    ? { captureDate: metadata.captureDate || null, orientation: metadata.orientation || null }
    : null;
}

function extractPhotoDate(dataUrl) {
  return extractPhotoMetadata(dataUrl)?.captureDate || null;
}

module.exports = { extractPhotoDate, extractPhotoMetadata };
