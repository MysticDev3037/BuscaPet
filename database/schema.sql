-- Schema inicial para uma base NOVA e exclusiva do BuscaPet.
-- Não executar automaticamente na base existente do grupo.
CREATE TABLE IF NOT EXISTS usuarios (
  id SERIAL PRIMARY KEY,
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  senha TEXT NOT NULL,
  cpf TEXT NOT NULL UNIQUE,
  data_nascimento DATE,
  telefone TEXT NOT NULL,
  foto_perfil TEXT,
  cep TEXT NOT NULL,
  rua TEXT NOT NULL,
  numero TEXT NOT NULL,
  complemento TEXT,
  bairro TEXT NOT NULL,
  cidade TEXT NOT NULL,
  estado CHAR(2) NOT NULL,
  data_criacao TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS pets (
  id SERIAL PRIMARY KEY,
  nome TEXT NOT NULL,
  especie TEXT NOT NULL CHECK (especie IN ('cão','gato','outro')),
  raca TEXT,
  idade INTEGER CHECK (idade BETWEEN 0 AND 99),
  cidade TEXT NOT NULL,
  regiao TEXT NOT NULL,
  bairro TEXT,
  recompensa NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (recompensa >= 0),
  descricao TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('perdido','encontrado','reencontrado')),
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  foto_url TEXT,
  contato TEXT,
  data_criacao TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS favoritos (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
  UNIQUE (usuario_id, pet_id)
);
CREATE TABLE IF NOT EXISTS denuncias (
  id SERIAL PRIMARY KEY,
  pet_id INTEGER NOT NULL REFERENCES pets(id) ON DELETE CASCADE,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  motivo TEXT NOT NULL,
  descricao TEXT,
  data_criacao TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS pets_usuario_id_idx ON pets(usuario_id);
CREATE INDEX IF NOT EXISTS favoritos_pet_id_idx ON favoritos(pet_id);
CREATE INDEX IF NOT EXISTS denuncias_pet_id_idx ON denuncias(pet_id);
CREATE INDEX IF NOT EXISTS denuncias_usuario_id_idx ON denuncias(usuario_id);
