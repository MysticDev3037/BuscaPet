const assert = require('node:assert/strict');
const { randomBytes, randomInt } = require('node:crypto');
const { once } = require('node:events');
const { createApp } = require('../server');

async function runSmoke(pool) {
  const client = await pool.connect();
  let server;
  let count = 0;
  try {
    await client.query('BEGIN');
    const db = await client.query('SELECT current_database() AS name');
    if (!process.env.BUSCAPET_INIT_DATABASE_NAME || db.rows[0].name !== process.env.BUSCAPET_INIT_DATABASE_NAME) {
      throw Error('Smoke test recusado: banco não autorizado.');
    }
    server = createApp(client).listen(0,'127.0.0.1');
    await once(server,'listening');
    const base = 'http://127.0.0.1:'+server.address().port;
    const pass = 'Teste!'+randomBytes(12).toString('hex')+'Aa1';
    const suffix = randomBytes(8).toString('hex');
    const cpf = () => [randomInt(100,1000),randomInt(100,1000),randomInt(100,1000)].join('.')+'-'+randomInt(10,100);
    async function call(path, status, method='GET', body, cookie) {
      const headers = { ...(cookie ? {cookie} : {}), ...(body!==undefined ? {'content-type':'application/json'} : {}) };
      const response = await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
      const data = await response.json();
      assert.equal(response.status,status,method+' '+path+' retornou '+response.status);
      count++;
      return {data,cookie:response.headers.get('set-cookie')?.split(';')[0]};
    }
    const form = (i) => ({nome:'Pessoa Teste '+(i===1?'Um':'Dois'),email:'teste-'+suffix+'-'+i+'@example.invalid',senha:pass,cpf:cpf(),data_nascimento:'2000-01-01',telefone:'67999999999',cep:'79000-000',rua:'Rua Teste',numero:'1',bairro:'Centro',cidade:'Campo Grande',estado:'MS'});
    const f1=form(1), f2=form(2);
    await call('/api/health',200);
    const u1=(await call('/api/cadastro',201,'POST',f1)).data;
    const u2=(await call('/api/cadastro',201,'POST',f2)).data;
    const saved=await client.query('SELECT senha FROM usuarios WHERE id=$1',[u1.id]);
    assert.match(saved.rows[0].senha,/^\$s1\$/);
    assert.notEqual(saved.rows[0].senha,pass);
    await call('/api/login',401,'POST',{email:f1.email,senha:'incorreta'});
    const a=(await call('/api/login',200,'POST',{email:f1.email,senha:pass})).cookie;
    const b=(await call('/api/login',200,'POST',{email:f2.email,senha:pass})).cookie;
    assert.ok(a && b && a!==b);
    assert.equal((await call('/api/sessao',200,'GET',undefined,a)).data.id,u1.id);
    await call('/api/usuarios/'+u1.id,403,'GET',undefined,b);
    await call('/api/usuarios/'+u1.id,403,'PUT',{nome:'Pessoa Errada'},b);
    await call('/api/usuarios/'+u1.id,200,'PUT',{nome:'Pessoa Atualizada',telefone:'67999999999'},a);
    const pet={nome:'Rex',especie:'cão',raca:'Mestiço',idade:3,cidade:'Campo Grande',regiao:'Centro',descricao:'Alerta fictício para teste automático.',status:'perdido',usuario_id:u2.id};
    await call('/api/pets',401,'POST',pet);
    const created=(await call('/api/pets',201,'POST',pet,a)).data;
    assert.ok(created.id);
    assert.equal('usuario_id' in created,false);
    const listing=(await call('/api/me/pets',200,'GET',undefined,a)).data;
    assert.ok(listing.some(p=>p.id===created.id));
    await call('/api/pets/'+created.id,200);
    await call('/api/pets/'+created.id,404,'DELETE',undefined,b);
    await call('/api/favoritos',200,'POST',{pet_id:created.id,usuario_id:u1.id},b);
    assert.deepEqual((await call('/api/favoritos/'+u2.id,200,'GET',undefined,b)).data,[created.id]);
    await call('/api/favoritos/'+u2.id,403,'GET',undefined,a);
    await call('/api/favoritos',200,'POST',{pet_id:created.id},b);
    await call('/api/denuncias',201,'POST',{pet_id:created.id,motivo:'Teste automático'},b);
    await call('/api/pets/'+created.id,200,'DELETE',undefined,a);
    await call('/api/pets/'+created.id,404);
    await call('/api/usuarios/'+u1.id,200,'DELETE',undefined,a);
    await call('/api/sessao',401,'GET',undefined,a);
    await call('/api/logout',200,'POST',undefined,b);
    await call('/api/sessao',401,'GET',undefined,b);
    console.log('BuscaPet: smoke PostgreSQL aprovado ('+count+' requisições HTTP); rollback dos dados de teste.');
    return count;
  } finally {
    if (server) await new Promise(resolve=>server.close(resolve));
    try { await client.query('ROLLBACK'); } finally { client.release(); }
  }
}
if (require.main === module) {
  require('dotenv').config({quiet:true});
  if (!process.env.DATABASE_URL) throw Error('DATABASE_URL obrigatória');
  const pool=require('../db');
  (async()=>{try{await require('../db-init').initDatabase(pool);await runSmoke(pool);} finally {await pool.end();}})().catch(err=>{console.error('Teste PostgreSQL falhou:',err.code || err.message);process.exitCode=1;});
}
module.exports={runSmoke};
