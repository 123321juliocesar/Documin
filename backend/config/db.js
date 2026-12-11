const mysql = require('mysql2/promise');
const { env } = require('./env');
const pool = mysql.createPool({
  ...env.db,
  waitForConnections: true,
  queueLimit: 0,
  timezone: 'Z',
  dateStrings: true,
  supportBigNumbers: true,
  bigNumberStrings: true,
  multipleStatements: false
});

async function transaction(fn) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const result = await fn(connection);
    await connection.commit();
    return result;
  } catch (e) {
    await connection.rollback();
    throw e;
  } finally {
    connection.release();
  }
}
module.exports = { pool, transaction };
