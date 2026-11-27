// Builds dist/one-king-one-crown-solo.html: a single offline file (solo vs bots, no server needed).
const fs = require('fs'); const path = require('path');
const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
let html = read('public/index.html').replace(/\?v=\d+/g, '');
html = html.replace(/<!--ONLINE-->[\s\S]*?<!--\/ONLINE-->/, '');
html = html.replace('<link rel="stylesheet" href="style.css">', `<style>\n${read('public/style.css')}\n</style>`);
const inline = (src, file) => { html = html.replace(`<script src="${src}"></script>`, () => `<script>\n${read(file).replace(/<\/script/gi, '<\\/script')}\n</script>`); };
inline('shared/engine.js', 'shared/engine.js');
inline('shared/room.js', 'shared/room.js');
inline('client.js', 'public/client.js');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/one-king-one-crown-solo.html'), html);
console.log('Built dist/one-king-one-crown-solo.html', (html.length / 1024).toFixed(0) + ' KB');
