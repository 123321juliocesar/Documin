const { pool } = require('../config/db');

const COUNT_SQL = `SELECT
  UTC_TIMESTAMP(3) AS now_utc,
  COALESCE(SUM(requested_at >= UTC_TIMESTAMP(3) - INTERVAL 1 HOUR), 0) AS provider_hour_used,
  COALESCE(SUM(requested_at >= UTC_TIMESTAMP(3) - INTERVAL 1 DAY), 0) AS provider_day_used,
  MIN(CASE WHEN requested_at >= UTC_TIMESTAMP(3) - INTERVAL 1 HOUR THEN requested_at END) AS provider_hour_oldest,
  MIN(CASE WHEN requested_at >= UTC_TIMESTAMP(3) - INTERVAL 1 DAY THEN requested_at END) AS provider_day_oldest,
  COALESCE(SUM(operation = ? AND requested_at >= UTC_TIMESTAMP(3) - INTERVAL 1 HOUR), 0) AS operation_hour_used,
  COALESCE(SUM(operation = ? AND requested_at >= UTC_TIMESTAMP(3) - INTERVAL 1 DAY), 0) AS operation_day_used,
  MIN(CASE WHEN operation = ? AND requested_at >= UTC_TIMESTAMP(3) - INTERVAL 1 HOUR THEN requested_at END) AS operation_hour_oldest,
  MIN(CASE WHEN operation = ? AND requested_at >= UTC_TIMESTAMP(3) - INTERVAL 1 DAY THEN requested_at END) AS operation_day_oldest
FROM ai_quota_requests
WHERE user_id = ? AND provider = ?
  AND requested_at >= UTC_TIMESTAMP(3) - INTERVAL 1 DAY`;

async function reserve({
  userId,
  requestId,
  provider,
  operation,
  providerLimits,
  operationLimits,
}) {
  const connection = await pool.getConnection();
  const lockName = `documin-ai:${userId}:${provider}`;
  let locked = false;
  let transactionStarted = false;
  let destroyConnection = false;
  try {
    const [lockRows] = await connection.query('SELECT GET_LOCK(?, 5) AS acquired', [lockName]);
    locked = Number(lockRows[0]?.acquired) === 1;
    if (!locked) return { lockUnavailable: true };

    await connection.beginTransaction();
    transactionStarted = true;
    const [existing] = await connection.execute(
      'SELECT request_id FROM ai_quota_requests WHERE user_id = ? AND request_id = ? LIMIT 1',
      [userId, requestId],
    );
    if (existing.length) {
      await connection.rollback();
      transactionStarted = false;
      return { duplicate: true };
    }

    const [rows] = await connection.execute(
      COUNT_SQL,
      [operation, operation, operation, operation, userId, provider],
    );
    const counts = rows[0];
    const providerHourUsed = Number(counts.provider_hour_used);
    const providerDayUsed = Number(counts.provider_day_used);
    const operationHourUsed = Number(counts.operation_hour_used);
    const operationDayUsed = Number(counts.operation_day_used);
    const blocked = providerHourUsed >= providerLimits.hourly
      || providerDayUsed >= providerLimits.daily
      || operationHourUsed >= operationLimits.hourly
      || operationDayUsed >= operationLimits.daily;
    if (blocked) {
      await connection.rollback();
      transactionStarted = false;
      return {
        allowed: false,
        now: counts.now_utc,
        providerHourUsed,
        providerDayUsed,
        providerHourOldest: counts.provider_hour_oldest,
        providerDayOldest: counts.provider_day_oldest,
        operationHourUsed,
        operationDayUsed,
        operationHourOldest: counts.operation_hour_oldest,
        operationDayOldest: counts.operation_day_oldest,
      };
    }

    await connection.execute(
      `INSERT INTO ai_quota_requests
        (user_id, request_id, provider, operation, requested_at)
       VALUES (?, ?, ?, ?, UTC_TIMESTAMP(3))`,
      [userId, requestId, provider, operation],
    );
    await connection.commit();
    transactionStarted = false;
    return {
      allowed: true,
      now: counts.now_utc,
      providerHourUsed: providerHourUsed + 1,
      providerDayUsed: providerDayUsed + 1,
      providerHourOldest: counts.provider_hour_oldest || counts.now_utc,
      providerDayOldest: counts.provider_day_oldest || counts.now_utc,
      operationHourUsed: operationHourUsed + 1,
      operationDayUsed: operationDayUsed + 1,
      operationHourOldest: counts.operation_hour_oldest || counts.now_utc,
      operationDayOldest: counts.operation_day_oldest || counts.now_utc,
    };
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error('No se pudo revertir la reserva de cuota de IA.', {
          code: rollbackError.code || 'AI_QUOTA_ROLLBACK_FAILED',
        });
      }
    }
    if (error.code === 'ER_DUP_ENTRY') return { duplicate: true };
    throw error;
  } finally {
    if (locked) {
      try {
        const [released] = await connection.query(
          'SELECT RELEASE_LOCK(?) AS released',
          [lockName],
        );
        if (Number(released[0]?.released) !== 1) destroyConnection = true;
      } catch (error) {
        destroyConnection = true;
        console.error('No se pudo liberar el bloqueo de cuota de IA.', {
          code: error.code || 'AI_QUOTA_LOCK_RELEASE_FAILED',
        });
      }
    }
    if (destroyConnection) connection.destroy();
    else connection.release();
  }
}

module.exports = { reserve };
