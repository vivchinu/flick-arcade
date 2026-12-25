// Turns a link into QR code squares: '1' is dark, read row by row. The maker is
// passed in because the server and the browser load it from different places.
export function qr(maker, url) {
  const code = maker(0, 'M');
  code.addData(url);
  code.make();
  const size = code.getModuleCount();
  let bits = '';
  for (let i = 0; i < size * size; i++) bits += code.isDark(Math.floor(i / size), i % size) ? 1 : 0;
  return { size, bits };
}
