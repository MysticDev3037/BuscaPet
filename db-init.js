const fs = require('node:fs/promises');
const path = require('node:path');

async function initDatabase(pool) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(78142001)");
    const result = await client.query("SELECT current_database() AS name");
    if (result.rows[0].name !== process.env.BUSCAPET_INIT_DATABASE_NAME) {
      throw new Error('Inicialização recusada: nome do banco não corresponde à configuração exclusiva.');
    }
    const schema = await fs.readFile(path.join(__dirname, 'database', 'schema.sql'), 'utf8');
    await client.query(schema);
    await client.query('COMMIT');
    console.log('BuscaPet: schema inicial verificado.');
  } catch (error) {
    await client.query('ROLLBACK').catch(()=>{});
    throw error;
  } finally {
    client.release();
  }
}
module.exports = {initDatabase};
