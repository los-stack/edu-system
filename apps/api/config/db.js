'use strict';

const pg = require('pg');
const env = require('./env');

const { Pool } = pg;

// DATE (OID 1082) — повертаємо як YYYY-MM-DD без зсуву часової зони.
pg.types.setTypeParser(1082, (value) => value);

const pool = new Pool({
  connectionString: env.databaseUrl,
  ssl: env.databaseSsl === 'false' ? false : {
    rejectUnauthorized: false
  }
});

pool.on('connect', () => {
  console.log('Підключено до PostgreSQL.');
});

pool.on('error', (err) => {
  console.error('Несподівана помилка idle-клієнта PostgreSQL:', err.message);
});

const query = (text, params) => pool.query(text, params);

async function withTransaction(callback) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await callback(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      console.error('Помилка ROLLBACK транзакції:', rollbackError.message);
    }
    throw error;
  } finally {
    client.release();
  }
}

module.exports = {
  query,
  withTransaction,
  pool
};
