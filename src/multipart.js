/**
 * Minimal multipart/form-data reader for a single file field.
 *
 * The app imports one file at a time, so a 60-line parser keeps the dependency
 * list at two packages (express + cookie-parser) and avoids shipping a
 * middleware most of which we never call.
 */
function parseHeaders(block) {
  const headers = {};
  for (const line of block.split('\r\n')) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    headers[line.slice(0, idx).trim().toLowerCase()] = line.slice(idx + 1).trim();
  }
  return headers;
}

function dispositionParam(value, key) {
  const re = new RegExp(`${key}="([^"]*)"`, 'i');
  const match = re.exec(value || '');
  return match ? match[1] : null;
}

/**
 * @param {Buffer} buffer raw request body
 * @param {string} contentType the request's content-type header
 * @returns {{field: string, filename: string|null, contentType: string|null, data: Buffer} | {error: string}}
 */
export function parseMultipart(buffer, contentType) {
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType || '');
  if (!boundaryMatch) return { error: 'Expected a multipart/form-data request with a boundary.' };
  const boundary = (boundaryMatch[1] || boundaryMatch[2]).trim();
  if (!boundary) return { error: 'Malformed multipart boundary.' };

  const delimiter = Buffer.from(`--${boundary}`);
  let cursor = buffer.indexOf(delimiter);
  if (cursor === -1) return { error: 'Malformed multipart body.' };

  while (cursor !== -1) {
    const afterDelimiter = cursor + delimiter.length;
    if (buffer.slice(afterDelimiter, afterDelimiter + 2).toString() === '--') break;

    const headerStart = afterDelimiter + 2; // skip CRLF after the boundary
    const headerEnd = buffer.indexOf('\r\n\r\n', headerStart);
    if (headerEnd === -1) break;

    const next = buffer.indexOf(delimiter, headerEnd);
    if (next === -1) break;

    const headers = parseHeaders(buffer.slice(headerStart, headerEnd).toString('utf8'));
    let contentEnd = next;
    if (buffer.slice(contentEnd - 2, contentEnd).toString() === '\r\n') contentEnd -= 2;

    const disposition = headers['content-disposition'] || '';
    const field = dispositionParam(disposition, 'name');
    const filename = dispositionParam(disposition, 'filename');
    if (field) {
      return {
        field,
        filename,
        contentType: headers['content-type'] || null,
        data: buffer.slice(headerEnd + 4, contentEnd),
      };
    }
    cursor = next;
  }
  return { error: 'No file part found in the upload.' };
}
