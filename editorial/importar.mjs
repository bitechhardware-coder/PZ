import { readFileSync } from 'node:fs';
import { scryptSync, createPrivateKey, createPublicKey, diffieHellman, createDecipheriv, createHash } from 'node:crypto';

const box = JSON.parse(readFileSync('editorial/entrega.json', 'utf8'));
const bytes = value => Buffer.from(value, 'base64');
const seed = scryptSync(process.env.WP_APP_PASSWORD, 'bitechhardware-coder/PZ/editorial/x25519/v1', 32);
const priv = createPrivateKey({key:Buffer.concat([Buffer.from('302e020100300506032b656e04220420','hex'),seed]),format:'der',type:'pkcs8'});
const pub = createPublicKey({key:bytes(box.ephemeral),format:'der',type:'spki'});
const key = createHash('sha256').update(diffieHellman({privateKey:priv,publicKey:pub})).digest();
const decipher = createDecipheriv('aes-256-gcm', key, bytes(box.nonce));
decipher.setAuthTag(bytes(box.tag));
const data = JSON.parse(Buffer.concat([decipher.update(bytes(box.data)),decipher.final()]));
const auth = 'Basic '+Buffer.from(process.env.WP_USERNAME.trim()+':'+process.env.WP_APP_PASSWORD.replace(/\s/g,'')).toString('base64');
async function api(path, method='GET', value, extra={}) {
  const headers = {Authorization:auth,...extra};
  let body=value;
  if (value && !Buffer.isBuffer(value)) {
    headers['Content-Type']='application/json';
    body=JSON.stringify(value);
  }
  const res=await fetch('https://bitech.cl/wp-json/wp/v2/'+path,{method,headers,body,redirect:'error'});
  const json=await res.json();
  if (!res.ok) throw Error('WordPress '+res.status+' '+String(json.code||''));
  return json;
}
const slug=encodeURIComponent(data.slug);
const cats=await api('categories?slug=tutoriales');
if(cats.length!==1) throw Error('Categoría Tutoriales no identificada.');
const posts=await api('posts?context=edit&status=any&slug='+slug);
if(posts.length>1 || posts.some(p=>p.status!=='draft' || p.title.raw!==data.title)) throw Error('El slug está ocupado.');
const coverSlug=data.slug+'-portada';
const found=await api('media?context=edit&slug='+encodeURIComponent(coverSlug));
if(found.length>1) throw Error('Portada ambigua.');
const media=found[0] || await api('media','POST',bytes(data.cover),{'Content-Type':'image/webp','Content-Disposition':'attachment; filename="'+coverSlug+'.webp"'});
const cover=await api('media/'+media.id,'POST',{alt_text:data.alt});
if(cover.alt_text!==data.alt) throw Error('Texto alternativo pendiente.');
const attrs={status:'draft',slug:data.slug,title:data.title,excerpt:data.excerpt,content:data.content,categories:[cats[0].id],featured_media:cover.id};
const post=await api(posts.length?'posts/'+posts[0].id:'posts','POST',attrs);
console.log('Borrador WordPress ID:',post.id);
await api('posts/'+post.id,'POST',{meta:data.meta});
const check=await api('posts/'+post.id+'?context=edit');
if(check.status!=='draft'||check.featured_media!==cover.id||!check.categories.includes(cats[0].id)||check.content.raw!==data.content||check.slug!==data.slug) throw Error('Verificación de entrada pendiente.');
for(const [k,v] of Object.entries(data.meta)) if(check.meta?.[k]!==v) throw Error('Yoast pendiente: '+k);
console.log('Verificados estado, categoría, contenido, portada y Yoast.');
