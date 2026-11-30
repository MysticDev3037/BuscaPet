const { Pool } = require('pg');

const pool = process.env.DATABASE_URL
  ? new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: process.env.DB_SSL_MODE === 'disable' ? false : { rejectUnauthorized: process.env.DB_SSL_VERIFY === 'true' },
      max: 5,
      connectionTimeoutMillis: 10000,
    })
  : new Pool({
      user: process.env.DB_USER || 'postgres',
      host: process.env.DB_HOST || 'localhost',
      database: process.env.DB_NAME || 'buscapet_db',
      password: process.env.DB_PASSWORD,
      port: Number(process.env.DB_PORT || 5432),
      connectionTimeoutMillis: 10000,
    });

pool.on('error', err => console.error('Erro no pool PostgreSQL:', err.code || err.name));
module.exports = pool;
