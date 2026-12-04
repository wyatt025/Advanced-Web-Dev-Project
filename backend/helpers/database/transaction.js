async function transaction(pool, rollbackLabel, work, lockName = null) {
    const connection = await pool.getConnection();
    let started = false;
    let lockAcquired = false;
    let reusable = true;
    try {
        if (lockName) {
            const [rows] = await connection.execute('SELECT GET_LOCK(?, 10) AS acquired', [lockName]);
            if (rows[0]?.acquired !== 1) {
                const error = new Error('Could not acquire the screening lock. Please try again.');
                error.code = 'SCREENING_LOCK_UNAVAILABLE';
                throw error;
            }
            lockAcquired = true;
        }
        await connection.beginTransaction();
        started = true;
        const result = await work(connection);
        await connection.commit();
        started = false;
        return result;
    } catch (error) {
        if (started) {
            try {
                await connection.rollback();
            } catch (rollbackError) {
                console.error(`${rollbackLabel} rollback failed:`, rollbackError.code || 'UNKNOWN_ERROR');
            }
        }
        throw error;
    } finally {
        if (lockAcquired) {
            try {
                const [rows] = await connection.execute('SELECT RELEASE_LOCK(?) AS released', [lockName]);
                if (rows[0]?.released !== 1) throw new Error('The screening lock was not released.');
            } catch (releaseError) {
                reusable = false;
                console.error(`${rollbackLabel} lock release failed:`, releaseError.code || 'UNKNOWN_ERROR');
            }
        }
        if (reusable || typeof connection.destroy !== 'function') connection.release();
        else connection.destroy();
    }
}

module.exports = { transaction };
