import sharp from 'sharp';

// Store listing images: the popup at its full 2x size, running off the bottom edge so its text stays readable
const [W, H, TOP, R] = [1280, 800, 48, 24];

for (const name of ['browse', 'script-page', 'scripts', 'secrets']) {
  const { width } = await sharp(`public/${name}.png`).metadata();
  const height = H - TOP, left = (W - width) / 2;
  const shape = `x="0" y="0" width="${width}" height="${height + R}" rx="${R}"`;
  const popup = await sharp(`public/${name}.png`)
    .extract({ left: 0, top: 0, width, height })
    .composite([{ input: Buffer.from(`<svg width="${width}" height="${height}"><rect ${shape}/></svg>`), blend: 'dest-in' }])
    .png()
    .toBuffer();
  const background = Buffer.from(`
    <svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
      <radialGradient id="glow" cx="50%" cy="40%" r="70%">
        <stop offset="0%" stop-color="#0369a1"/>
        <stop offset="100%" stop-color="#0b1a30"/>
      </radialGradient>
      <filter id="shadow" x="-20%" y="-20%" width="140%" height="140%">
        <feDropShadow dx="0" dy="12" stdDeviation="28" flood-opacity="0.5"/>
      </filter>
      <rect width="100%" height="100%" fill="url(#glow)"/>
      <g transform="translate(${left} ${TOP})"><rect ${shape} fill="#fff" filter="url(#shadow)"/></g>
    </svg>`);
  const output = `public/store-${name}-1280x800.png`;
  await sharp(background).composite([{ input: popup, top: TOP, left }]).png().toFile(output);
  console.log(`✓ Generated ${output}`);
}
