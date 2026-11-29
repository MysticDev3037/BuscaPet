const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { createApp } = require('../server');
const { hashPassword, verifyPassword } = require('../auth-session');

test('hash scrypt com salt aleatório; compatibilidade com senha antiga', async () => {
  const hash = await hashPassword('SenhaForte!123');
  assert.equal(hash.length, 59);
  assert.notEqual(hash, 'SenhaForte!123');
  assert.notEqual(await hashPassword('SenhaForte!123'), hash);
  assert.equal(await verifyPassword('SenhaForte!123', hash), true);
  assert.equal(await verifyPassword('errada', hash), false);
  assert.equal(await verifyPassword('legado', 'legado'), true);
  assert.equal(await verifyPassword('legado', '$s1$inválido'), false);
});

test('API: autenticação, propriedade, privacidade, validação e logout', async t => {
  const user = {id:1,nome:'Pessoa Teste',email:'pessoa@example.com',telefone:'67999999999',cpf:'000.000.000-00',senha:'SenhaAntiga!1'};
  const pet = {id:2,usuario_id:2,nome:'Bidu',especie:'cão',status:'perdido',contato:null,private_data:'não publicar'};
  const own = {...pet,id:1,usuario_id:1};
  const calls = [];
  let favorite = false;
  const pool = {async query(sql, params = []) {
    calls.push([sql, params]);
    if (sql.includes('FROM usuarios WHERE email')) return {rows: params[0]===user.email ? [{...user}] : []};
    if (sql.startsWith('UPDATE usuarios SET senha')) { user.senha=params[0]; return {rows:[]}; }
    if (sql.includes('FROM usuarios WHERE id')) {const {senha,...safe}=user; return {rows: String(params[0])==='1'?[safe]:[]};}
    if (sql.startsWith('INSERT INTO usuarios')) return {rows:[{id:3,nome:params[0],email:params[1]}]};
    if (sql.startsWith('SELECT * FROM pets WHERE usuario_id')) return {rows:[own]};
    if (sql.startsWith('SELECT * FROM pets WHERE id')) return {rows:[pet]};
    if (sql.startsWith('SELECT * FROM pets')) return {rows:[pet,own]};
    if (sql.startsWith('INSERT INTO pets')) return {rows:[{...own,nome:params[0],usuario_id:params[10]}]};
    if (sql.startsWith('DELETE FROM pets')) return {rows:String(params[0])==='1'&&params[1]==='1'?[{id:1}]:[]};
    if (sql.startsWith('SELECT id FROM favoritos')) return {rows:favorite?[{id:1}]:[]};
    if (sql.startsWith('INSERT INTO favoritos')) {favorite=true; return {rows:[]};}
    if (sql.startsWith('DELETE FROM favoritos')) {favorite=false; return {rows:[]};}
    if (sql.startsWith('SELECT pet_id FROM favoritos')) return {rows:favorite?[{pet_id:2}]:[]};
    if (sql.startsWith('INSERT INTO denuncias')) return {rows:[{id:1}]};
    throw new Error('Consulta inesperada: '+sql);
  }};
  const app = createApp(pool);
  const server = app.listen(0,'127.0.0.1');
  await require('node:events').once(server,'listening');
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base = 'http://127.0.0.1:'+server.address().port;
  let cookie = '';
  async function request(url, method='GET', body, authenticated=true, extra={}) {
    const headers = {...extra};
    if (authenticated && cookie) headers.cookie=cookie;
    if (body !== undefined) headers['Content-Type']='application/json';
    const res=await fetch(base+url,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:res.status,body:await res.json(),cookie:res.headers.get('set-cookie')};
  }
  for (const [url,method] of [['/api/pets/2','DELETE'],['/api/pets','POST'],['/api/usuarios/1','GET'],['/api/usuarios/1','PUT'],['/api/usuarios/1','DELETE'],['/api/favoritos/1','GET'],['/api/favoritos','POST'],['/api/denuncias','POST'],['/api/me/pets','GET']]) {
    assert.equal((await request(url,method,undefined,false)).status,401,url);
  }
  const list=await request('/api/pets');
  assert.equal(list.status,200);
  assert.equal('usuario_id' in list.body[0],false);
  assert.equal('private_data' in list.body[0],false);
  assert.equal((await request('/api/pets/abc')).status,400);
  assert.equal((await request('/api/login','POST',{email:user.email,senha:'errada'})).status,401);
  const login=await request('/api/login','POST',{email:user.email,senha:'SenhaAntiga!1'});
  assert.equal(login.status,200);
  assert.match(login.cookie,/HttpOnly/i);
  assert.match(login.cookie,/SameSite=Lax/i);
  assert.equal('senha' in login.body,false);
  assert.match(user.senha,/^\$s1\$/);
  cookie=login.cookie.split(';')[0];
  assert.equal((await request('/api/sessao')).body.id,1);
  assert.equal((await request('/api/usuarios/2')).status,403);
  assert.equal((await request('/api/usuarios/2','PUT',{})).status,403);
  assert.equal((await request('/api/usuarios/2','DELETE')).status,403);
  assert.equal((await request('/api/favoritos/2')).status,403);
  assert.equal((await request('/api/pets/2','DELETE')).status,404);
  assert.equal((await request('/api/me/pets')).body.length,1);
  const data={nome:'Rex',especie:'cão',cidade:'Campo Grande',regiao:'Centro',descricao:'Descrição de teste válida.',status:'perdido',usuario_id:2};
  for (const bad of [{idade:-1},{idade:'2abc'},{recompensa:-1},{regiao:''},{foto_url:'javascript:evil()'}]) {
    assert.equal((await request('/api/pets','POST',{...data,...bad})).status,400);
  }
  assert.equal((await request('/api/pets','POST',data,true,{origin:'https://outro.example'})).status,403);
  assert.equal((await request('/api/pets','POST',data)).status,201);
  assert.equal(calls.find(([q])=>q.startsWith('INSERT INTO pets'))[1][10],'1');
  assert.equal((await request('/api/favoritos','POST',{pet_id:2,usuario_id:2})).body.acao,'adicionado');
  assert.equal(calls.find(([q])=>q.startsWith('INSERT INTO favoritos'))[1][0],'1');
  assert.deepEqual((await request('/api/favoritos/1')).body,[2]);
  assert.equal((await request('/api/favoritos','POST',{pet_id:2})).body.acao,'removido');
  assert.equal((await request('/api/denuncias','POST',{pet_id:2,usuario_id:2,motivo:'Teste'})).status,201);
  assert.equal(calls.find(([q])=>q.startsWith('INSERT INTO denuncias'))[1][1],'1');
  assert.equal((await request('/api/pets/1','DELETE')).status,200);
  const registration={nome:'Outra Pessoa',email:'outra@example.com',senha:'SenhaForte!123',cpf:'123.456.789-00',telefone:'67999999999',cep:'79000-000',rua:'Rua Teste',numero:'1',bairro:'Centro',cidade:'Campo Grande',estado:'MS',data_nascimento:'2000-01-01'};
  assert.equal((await request('/api/cadastro','POST',{...registration,data_nascimento:'2026-02-31'})).status,400);
  assert.equal((await request('/api/cadastro','POST',registration)).status,201);
  assert.match(calls.find(([q])=>q.startsWith('INSERT INTO usuarios'))[1][2],/^\$s1\$/);
  assert.equal((await request('/api/logout','POST')).status,200);
  assert.equal((await request('/api/sessao')).status,401);
});

test('JavaScript das páginas compila e cliente escapa HTML e valida fotos', async () => {
  for (const filename of fs.readdirSync('public').filter(f=>f.endsWith('.html'))) {
    const html=fs.readFileSync('public/'+filename,'utf8');
    for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
      if (!/\bsrc=/.test(match[1])) new vm.Script(match[2],{filename});
    }
  }
  const window={};
  let removed=false;
  const ctx={window,URL,localStorage:{removeItem(){removed=true;}},fetch:async()=>({ok:false,status:401,json:async()=>({erro:'sessão'})})};
  vm.runInNewContext(fs.readFileSync('public/client-utils.js','utf8'),ctx);
  const client=window.BPClient;
  assert.equal(client.escapeHTML('<img src="x" onerror="x">'),'&lt;img src=&quot;x&quot; onerror=&quot;x&quot;&gt;');
  assert.equal(client.imageURL('javascript:alert(1)'),'');
  assert.equal(client.imageURL('data:image/svg+xml;base64,AAAA'),'');
  assert.equal(client.normalize(' São João '),'sao joao');
  assert.equal(client.species('outro'),'Outro');
  assert.equal(client.dateLabel(null),'Data não informada');
  assert.equal(await client.session(),null);
  assert.equal(removed,true);
});
