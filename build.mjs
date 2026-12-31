// Bundles the page, its fonts and the Freenet client into dist/index.html.
import {readFileSync as read,writeFileSync as write,mkdirSync} from 'node:fs';
import {build} from 'esbuild';
const str=file=>read(file,'utf8');
const js=(await build({entryPoints:['src/main.js'],write:false,bundle:true,platform:'browser',
  target:'es2022',external:['ws'],minify:true,legalComments:'inline'})).outputFiles[0].text;
const style=str('src/base.css').replaceAll(/url\("(fonts\/[^"]+)"\)/g,
  (_,file)=>'url(data:font/woff2;base64,'+read('src/'+file).toString('base64')+')');
const html=str('src/index.html')
  .replace('/* STYLES */',()=>style+str('src/style.css'))
  .replace('/* MODULE */',()=>js);
mkdirSync('dist',{recursive:true});
write('dist/index.html',html+'\n<!--\n'+str('THIRD_PARTY_NOTICES.md')+'\n-->\n');
console.log('dist/index.html',html.length,'characters');
