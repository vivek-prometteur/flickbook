import { createServer } from 'node:net';

/** Body and headers of a received plain-text email, decoded. */
function parseMail(raw) {
  const [head, ...rest] = raw.split('\r\n\r\n');
  const headers = head.replace(/\r\n[ \t]+/g, ' ');
  const header = (name) => headers.match(new RegExp(`^${name}: (.*)$`, 'im'))?.[1] ?? '';
  const body = rest.join('\r\n\r\n');
  const encoding = header('Content-Transfer-Encoding').toLowerCase();
  let text = body;
  if (encoding === 'base64') text = Buffer.from(body, 'base64').toString('utf8');
  if (encoding === 'quoted-printable') {
    const bytes = body
      .replace(/=\r\n/g, '')
      .replace(/=([0-9A-F]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    text = Buffer.from(bytes, 'latin1').toString('utf8');
  }
  return { subject: header('Subject'), messageId: header('Message-ID'), text };
}

/**
 * A mail server that keeps what it gets, for one test file.
 * `refuse`: addresses answered with 550, quoting the address, as real servers do.
 */
export function createFakeSmtp() {
  const mails = [];
  const refuse = new Set();
  const server = createServer((socket) => {
    let buffer = '';
    let to = '';
    let inData = false;
    const say = (line) => socket.write(`${line}\r\n`);
    socket.on('error', () => {});
    socket.on('data', (chunk) => {
      buffer += chunk.toString('latin1');
      for (;;) {
        const end = buffer.indexOf(inData ? '\r\n.\r\n' : '\r\n');
        if (end < 0) return;
        const part = buffer.slice(0, end);
        buffer = buffer.slice(end + (inData ? 5 : 2));
        if (inData) {
          inData = false;
          mails.push({ to, ...parseMail(part) });
          say('250 queued');
        } else if (/^RCPT/i.test(part)) {
          to = part.match(/<(.*)>/)[1];
          say(refuse.has(to) ? `550 <${to}> no such user` : '250 ok');
        } else if (/^DATA/i.test(part)) {
          inData = true;
          say('354 go on');
        } else if (/^QUIT/i.test(part)) {
          socket.end('221 bye\r\n');
        } else {
          say('250 ok');
        }
      }
    });
    say('220 test');
  });
  return {
    mails,
    refuse,
    start: (port) => new Promise((resolve) => server.listen(port, '127.0.0.1', resolve)),
    stop: () => new Promise((resolve) => server.close(() => resolve())),
  };
}
