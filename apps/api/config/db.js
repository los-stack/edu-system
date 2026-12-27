const pg = require('pg');
const { Pool } = pg;
require('dotenv').config();

// DATE (OID 1082) — це календарна дата без часу/часового поясу.
// Повертаємо її як рядок YYYY-MM-DD, щоб pg не зсував дату через локальний TZ.
pg.types.setTypeParser(1082, (value) => value);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'false' ? false : {
    rejectUnauthorized: false 
  }
});

pool.on('connect', () => {
  console.log('Успішне підключення до PostgreSQL!');
});

pool.on('error', (err) => {
  console.error('Неочікувана помилка idle-клієнта PostgreSQL:', err.message);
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
