const express = require('express');
const path = require('path');
const { hashPassword, verifyPassword, sessionManager, loginLimiter, PREFIX } = require('./auth-session');
function createApp(pool) {
const app = express();
const sessions = sessionManager();
if (process.env.RENDER === 'true') app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use('/api', (req,res,next) => {
  res.set('Cache-Control','no-store');
  const origin = req.get('origin');
  if (!['GET','HEAD','OPTIONS'].includes(req.method) && origin) {
    try { if (new URL(origin).host !== req.get('host')) return res.status(403).json({erro:'Origem não permitida.'}); }
    catch { return res.status(403).json({erro:'Origem não permitida.'}); }
  }
  next();
});
function owner(req,res,next) {
  if (String(req.params.id ?? req.params.usuario_id) !== req.userId) return res.status(403).json({erro:'Acesso não permitido.'});
  next();
}
const validId = id => /^\d{1,15}$/.test(String(id)) && Number(id)>0 && Number.isSafeInteger(Number(id));
const validText = (v,max,min=0) => typeof v==='string' && v.trim().length>=min && v.trim().length<=max;
const validPhoto = v => v==null || v==='' || (typeof v==='string' && v.length<=2800000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(v));
const publicPet = p => Object.fromEntries(['id','nome','especie','raca','idade','cidade','regiao','bairro','recompensa','descricao','status','foto_url','contato','data_criacao','created_at'].filter(k=>Object.hasOwn(p,k)).map(k=>[k,p[k]]));
const userColumns = 'id, nome, email, telefone, foto_perfil, cpf, data_nascimento';

app.use(express.json({ limit: '4mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ================= VALIDAÇÕES =================
const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function validarSenha(senha) {
  if (typeof senha !== 'string') return { ok: false, erro: 'Senha inválida.' };
  const regras = [
    senha.length >= 8,
    /[A-Z]/.test(senha),
    /[a-z]/.test(senha),
    /\d/.test(senha),
    /[@$!%*?&]/.test(senha),
  ];
  const cumpridas = regras.filter(Boolean).length;
  if (senha.length < 8 || senha.length > 128 || cumpridas < 4) {
    return {
      ok: false,
      erro: 'Senha fraca. Use 8+ caracteres e cumpra pelo menos 4 regras: maiúscula, minúscula, número e símbolo.',
    };
  }
  return { ok: true };
}

function validarTelefone(telefone) {
  if (typeof telefone !== 'string') return false;
  const digits = telefone.replace(/\D/g, '');
  return digits.length === 10 || digits.length === 11;
}

function validarNomePet(nome) {
  if (typeof nome !== 'string') return false;
  const limpo = nome.trim();
  if (limpo.length < 2 || limpo.length > 40) return false;
  if (/\d/.test(limpo)) return false;
  return /^[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ\s'-]*$/.test(limpo);
}

function validarEmail(email) {
  return typeof email === 'string' && emailRegex.test(email) && email.length <= 254;
}

app.get('/api/health', async (req,res) => {
  try {
    await pool.query('SELECT 1 FROM usuarios LIMIT 1');
    await pool.query('SELECT 1 FROM pets LIMIT 1');
    res.json({ok:true,version:'1.0.1',database:'connected'});
  } catch (err) {
    console.error('Health check PostgreSQL:',err.code || err.name);
    res.status(503).json({ok:false,database:'unavailable'});
  }
});

// ================= PETS =================
app.get('/api/pets', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM pets ORDER BY id DESC');
    res.json(result.rows.map(publicPet));
  } catch (err) {
    console.error("ERRO AO BUSCAR PETS:", err.code || err.name);
    res.status(500).json({ erro: 'Erro ao buscar pets' });
  }
});

app.get('/api/pets/:id', async (req, res) => {
  try {
    const { id } = req.params;
    if (!validId(id)) return res.status(400).json({erro:'Identificador inválido.'});
    const result = await pool.query('SELECT * FROM pets WHERE id = $1', [id]);
    if (result.rows.length === 0) return res.status(404).json({ erro: 'Pet não encontrado' });
    res.json(publicPet(result.rows[0]));
  } catch (err) {
    console.error("ERRO AO BUSCAR PET:", err.code || err.name);
    res.status(500).json({ erro: 'Erro ao buscar pet' });
  }
});

app.post('/api/pets', sessions.require, async (req, res) => {
  try {
    const { nome, especie, raca, idade, cidade, regiao, bairro, recompensa, descricao, status, foto_url, contato } = req.body || {};
    const usuario_id = req.userId;

    // Validação no back
    if (!validarNomePet(nome)) {
      return res.status(400).json({ erro: 'Nome do pet inválido. Use apenas letras, mínimo 2 e máximo 40 caracteres.' });
    }
    if (!['cão', 'gato', 'outro'].includes(especie)) {
      return res.status(400).json({ erro: 'Espécie inválida.' });
    }
    if (!['perdido', 'encontrado'].includes(status)) {
      return res.status(400).json({ erro: 'Status inválido.' });
    }
    if (!validText(descricao,3000,10)) {
      return res.status(400).json({ erro: 'A descrição deve ter pelo menos 10 caracteres.' });
    }
    if (contato && !validarTelefone(contato)) {
      return res.status(400).json({ erro: 'Telefone de contato inválido.' });
    }
    if (!validText(cidade,100,2) || !validText(regiao,100,2) || (raca && !validText(raca,100)) || (bairro && !validText(bairro,100)) || !validPhoto(foto_url)) return res.status(400).json({erro:'Confira região, cidade, raça e foto.'});

    // Converte campos numéricos vazios
    const idadeNumerica = idade === '' || idade === null || idade === undefined
      ? null
      : Number(idade);
    const recompensaNumerica = recompensa === '' || recompensa === null || recompensa === undefined
      ? 0
      : Number(recompensa);
    if ((idadeNumerica !== null && (!Number.isInteger(idadeNumerica) || idadeNumerica < 0 || idadeNumerica > 99)) || !Number.isFinite(recompensaNumerica) || recompensaNumerica < 0 || recompensaNumerica > 1000000) return res.status(400).json({erro:'Idade ou recompensa inválida.'});

    // Confere se o usuário existe (evita erro de foreign key)
    const userCheck = await pool.query('SELECT id FROM usuarios WHERE id = $1', [usuario_id]);
    if (userCheck.rows.length === 0) {
      return res.status(400).json({ erro: 'Sua sessão expirou. Faça login de novo.' });
    }

    const result = await pool.query(
      `INSERT INTO pets (nome, especie, raca, idade, cidade, regiao, bairro, recompensa, descricao, status, usuario_id, foto_url, contato)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *`,
      [nome.trim(), especie, raca, idadeNumerica, cidade, regiao, bairro, recompensaNumerica, descricao, status, usuario_id, foto_url, contato]
    );
    res.status(201).json(publicPet(result.rows[0]));
  } catch (err) {
    console.error("ERRO AO CADASTRAR PET:", err.code || err.name);
    res.status(500).json({ erro: 'Erro ao cadastrar pet. Tente novamente.' });
  }
});

app.delete('/api/pets/:id', sessions.require, async (req, res) => {
  try {
    const { id } = req.params;
    if (!validId(id)) return res.status(400).json({erro:'Identificador inválido.'});
    const deleted = await pool.query('DELETE FROM pets WHERE id = $1 AND usuario_id = $2 RETURNING id', [id,req.userId]);
    if (!deleted.rows.length) return res.status(404).json({erro:'Alerta não encontrado na sua conta.'});
    res.json({ mensagem: 'Pet excluído com sucesso' });
  } catch (err) {
    console.error("ERRO AO EXCLUIR PET:", err.code || err.name);
    res.status(500).json({ erro: 'Erro ao excluir pet' });
  }
});

app.get('/api/me/pets', sessions.require, async (req,res) => {
  try {
    const result = await pool.query('SELECT * FROM pets WHERE usuario_id = $1 ORDER BY id DESC',[req.userId]);
    res.json(result.rows.map(publicPet));
  } catch { res.status(500).json({erro:'Não foi possível carregar seus alertas.'}); }
});

// ================= USUÁRIOS =================
app.post('/api/cadastro', loginLimiter(), async (req, res) => {
  try {
    const { 
      nome, email, senha, cpf, data_nascimento, telefone, foto_perfil,
      cep, rua, numero, complemento, bairro, cidade, estado 
    } = req.body || {};

    // Validação no back
    if (!validText(nome,120,3) || nome.trim().split(/\s+/).length < 2) {
      return res.status(400).json({ erro: 'Informe seu nome completo (nome e sobrenome).' });
    }
    if (!validarEmail(email)) {
      return res.status(400).json({ erro: 'E-mail inválido.' });
    }
    if (!validarSenha(senha).ok) {
      return res.status(400).json({ erro: validarSenha(senha).erro });
    }
    if (!validarTelefone(telefone)) {
      return res.status(400).json({ erro: 'Telefone inválido. Use DDD + número.' });
    }
    if (!/^\d{3}\.\d{3}\.\d{3}-\d{2}$/.test(cpf || '')) {
      return res.status(400).json({ erro: 'CPF inválido. Use o formato 000.000.000-00.' });
    }
    if (!/^\d{5}-?\d{3}$/.test(cep || '')) {
      return res.status(400).json({ erro: 'CEP inválido.' });
    }
    if (!validText(rua,200,1) || !validText(String(numero ?? ''),30,1) || !validText(bairro,100,1) || !validText(cidade,100,1) || !/^[A-Za-z]{2}$/.test(estado || '') || !validPhoto(foto_perfil) || (complemento && !validText(complemento,200))) {
      return res.status(400).json({ erro: 'Preencha todos os campos obrigatórios do endereço.' });
    }

    if (data_nascimento) {
      const date = new Date(data_nascimento + 'T00:00:00Z');
      if (typeof data_nascimento !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(data_nascimento) || Number.isNaN(date.getTime()) || date.toISOString().slice(0,10) !== data_nascimento || date > new Date()) return res.status(400).json({erro:'Data de nascimento inválida.'});
    }
    const senhaHash = await hashPassword(senha);
    const result = await pool.query(
      `INSERT INTO usuarios 
       (nome, email, senha, cpf, data_nascimento, telefone, foto_perfil, cep, rua, numero, complemento, bairro, cidade, estado) 
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) 
       RETURNING id, nome, email, foto_perfil`,
      [nome.trim(), email.toLowerCase(), senhaHash, cpf, data_nascimento, telefone, foto_perfil, cep, rua, numero, complemento, bairro, cidade, String(estado).toUpperCase()]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("ERRO NO CADASTRO:", err.code || err.name);
    if (err.code === '23505') {
      if (String(err.detail || '').includes('cpf')) {
        return res.status(400).json({ erro: 'Este CPF já está cadastrado no sistema.' });
      }
      if (String(err.detail || '').includes('email')) {
        return res.status(400).json({ erro: 'Este e-mail já está cadastrado.' });
      }
      return res.status(400).json({ erro: 'Dados duplicados. Verifique e tente novamente.' });
    }
    res.status(500).json({ erro: err.code === '22001' ? 'Um campo excede o limite do banco. Entre em contato com o suporte.' : 'Erro interno ao cadastrar.' });
  }
});

app.get('/api/usuarios/:id', sessions.require, owner, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query(
      'SELECT ' + userColumns + ' FROM usuarios WHERE id = $1',
      [id]
    );
    if (result.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error("ERRO AO BUSCAR USUÁRIO:", err.code || err.name);
    res.status(500).json({ erro: 'Erro ao buscar usuário' });
  }
});

app.post('/api/login', loginLimiter(), async (req,res) => {
  try {
    const { email, senha } = req.body || {};
    if (!validarEmail(email) || typeof senha !== 'string' || !senha || senha.length > 128) return res.status(400).json({erro:'Informe e-mail e senha válidos.'});
    const result = await pool.query('SELECT ' + userColumns + ', senha FROM usuarios WHERE email = $1',[email.toLowerCase()]);
    const row = result.rows[0];
    if (!row || !(await verifyPassword(senha,row.senha))) return res.status(401).json({erro:'E-mail ou senha incorretos'});
    if (!row.senha.startsWith(PREFIX)) {
      try { await pool.query('UPDATE usuarios SET senha = $1 WHERE id = $2 AND senha = $3',[await hashPassword(senha),row.id,row.senha]); }
      catch (err) {
        if (err.code !== '22001') throw err;
        console.error('Coluna usuarios.senha precisa aceitar pelo menos 59 caracteres.');
      }
    }
    const {senha: ignored,...user} = row;
    sessions.start(req,res,user.id);
    res.json(user);
  } catch (err) {
    console.error('ERRO NO LOGIN:',err.code || err.name);
    res.status(500).json({erro:'Erro no servidor'});
  }
});
app.get('/api/sessao', sessions.require, async (req,res) => {
  try {
    const result = await pool.query('SELECT ' + userColumns + ' FROM usuarios WHERE id = $1',[req.userId]);
    if (!result.rows.length) { sessions.end(req,res); return res.status(401).json({erro:'Entre novamente.'}); }
    res.json(result.rows[0]);
  } catch { res.status(500).json({erro:'Não foi possível verificar a sessão.'}); }
});
app.post('/api/logout',(req,res) => { sessions.end(req,res); res.json({mensagem:'Sessão encerrada.'}); });

app.put('/api/usuarios/:id', sessions.require, owner, async (req, res) => {
  try {
    const { id } = req.params;
    const { nome, telefone, foto_perfil } = req.body || {};
    if (!validText(nome,120,3) || nome.trim().split(/\s+/).length < 2) {
      return res.status(400).json({ erro: 'Informe nome completo.' });
    }
    if (!validPhoto(foto_perfil) || (telefone && !validarTelefone(telefone))) {
      return res.status(400).json({ erro: 'Confira o telefone e o formato da foto.' });
    }
    const result = await pool.query(
      'UPDATE usuarios SET nome = $1, telefone = $2, foto_perfil = $3 WHERE id = $4 RETURNING id, nome, email, telefone, foto_perfil',
      [nome, telefone, foto_perfil, id]
    );
    if (result.rows.length === 0) return res.status(404).json({ erro: 'Usuário não encontrado' });
    res.json(result.rows[0]);
  } catch (err) {
    console.error("ERRO AO ATUALIZAR USUÁRIO:", err.code || err.name);
    res.status(500).json({ erro: 'Erro ao atualizar usuário' });
  }
});

app.delete('/api/usuarios/:id', sessions.require, owner, async (req, res) => {
  try {
    const { id } = req.params;
    const result = await pool.query('DELETE FROM usuarios WHERE id = $1 RETURNING id', [id]);
    if (result.rows.length === 0) {
      return res.status(404).json({ erro: 'Usuário não encontrado.' });
    }
    sessions.revoke(id);
    sessions.end(req,res);
    res.json({ mensagem: 'Conta excluída com sucesso.' });
  } catch (err) {
    console.error("ERRO AO DELETAR USUÁRIO:", err.code || err.name);
    res.status(err.code==='23503'?409:500).json({erro:err.code==='23503'?'Remova seus registros vinculados antes de excluir a conta.':'Erro ao desativar conta.'});
  }
});

// ================= FAVORITOS =================
app.get('/api/favoritos/:usuario_id', sessions.require, owner, async (req, res) => {
  try {
    const { usuario_id } = req.params;
    const result = await pool.query('SELECT pet_id FROM favoritos WHERE usuario_id = $1', [usuario_id]);
    res.json(result.rows.map(r => r.pet_id));
  } catch (err) {
    console.error("ERRO AO BUSCAR FAVORITOS:", err.code || err.name);
    res.status(500).json({ erro: 'Erro ao buscar favoritos' });
  }
});

app.post('/api/favoritos', sessions.require, async (req, res) => {
  try {
    const { pet_id } = req.body || {};
    const usuario_id = req.userId;
    if (!validId(pet_id)) {
      return res.status(400).json({ erro: 'Dados incompletos.' });
    }
    const existe = await pool.query('SELECT id FROM favoritos WHERE usuario_id = $1 AND pet_id = $2', [usuario_id, pet_id]);
    if (existe.rows.length > 0) {
      await pool.query('DELETE FROM favoritos WHERE usuario_id = $1 AND pet_id = $2', [usuario_id, pet_id]);
      return res.json({ acao: 'removido' });
    } else {
      await pool.query('INSERT INTO favoritos (usuario_id, pet_id) VALUES ($1, $2)', [usuario_id, pet_id]);
      return res.json({ acao: 'adicionado' });
    }
  } catch (err) {
    console.error("ERRO AO FAVORITAR:", err.code || err.name);
    res.status(500).json({ erro: 'Erro ao favoritar' });
  }
});

// ================= DENÚNCIAS =================
app.post('/api/denuncias', sessions.require, async (req, res) => {
  try {
    const { pet_id, motivo, descricao } = req.body || {};
    const usuario_id = req.userId;
    if (!validId(pet_id) || !validText(motivo,100,1) || (descricao && !validText(descricao,2000))) {
      return res.status(400).json({ erro: 'Dados incompletos para a denúncia.' });
    }
    const result = await pool.query(
      `INSERT INTO denuncias (pet_id, usuario_id, motivo, descricao)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [pet_id, usuario_id, motivo, descricao]
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    console.error("ERRO AO DENUNCIAR:", err.code || err.name);
    res.status(500).json({ erro: 'Erro ao registrar denúncia.' });
  }
});

app.use((err,req,res,next) => {
  if (res.headersSent) return next(err);
  res.status(err.type==='entity.too.large'?413:err.status===400?400:500).json({erro:'Não foi possível processar os dados.'});
});
return app;
}
if (require.main === module) {
  require('dotenv').config({quiet:true});
  async function start() {
    if (process.env.BUSCAPET_INIT_DB === 'true' && !process.env.DATABASE_URL) throw Error('DATABASE_URL não configurada.');
    const pool = require('./db');
    if (process.env.BUSCAPET_INIT_DB === 'true') {
      await require('./db-init').initDatabase(pool);
      if (process.env.BUSCAPET_SMOKE_TEST === 'true') await require('./tests/postgres-smoke.cjs').runSmoke(pool);
    }
    const port = process.env.PORT || 3000;
    const http = createApp(pool).listen(port,'0.0.0.0',()=>console.log('Servidor BuscaPet na porta '+port));
    process.once('SIGTERM',()=>http.close(()=>pool.end().then(()=>process.exit(0))));
  }
  start().catch(err=>{ console.error('Falha na inicialização do BuscaPet:',err.code || err.message); process.exit(1); });
}
module.exports = {createApp};
