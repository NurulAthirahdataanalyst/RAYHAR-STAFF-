const { Pool } = require('pg');
require('dotenv').config({ path: '.env' });
const { getDbSslConfig } = require('./utils/dbSsl');

async function runMigration() {
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL || process.env.SUPABASE_DB_URL,
    ssl: getDbSslConfig()
  });

  const client = await pool.connect();
  try {
    console.log('--- Starting Branch ID & Multi-Company Unique Code Migration ---');
    await client.query('BEGIN');

    // 1. Ensure company_id is populated (default 1 = Rayhar Travels)
    await client.query(`UPDATE branches SET company_id = 1 WHERE company_id IS NULL;`);
    console.log('✓ Backfilled NULL branches.company_id to 1');

    // 2. Drop single-column FKs referencing branches(code) so branches(code) can be shared across companies
    await client.query(`ALTER TABLE profiles DROP CONSTRAINT IF EXISTS fk_profiles_branch;`);
    await client.query(`ALTER TABLE company_user_roles DROP CONSTRAINT IF EXISTS company_user_roles_branch_id_fkey;`);
    console.log('✓ Dropped single-column foreign keys referencing branches(code)');

    // 3. Add surrogate id SERIAL column to branches if missing
    const idColCheck = await client.query(`
      SELECT column_name
      FROM information_schema.columns
      WHERE table_name = 'branches' AND column_name = 'id';
    `);
    if (idColCheck.rows.length === 0) {
      await client.query(`ALTER TABLE branches ADD COLUMN id SERIAL;`);
      console.log('✓ Added branches.id SERIAL column');
    } else {
      console.log('✓ branches.id column already exists');
    }

    // 4. Replace PRIMARY KEY (code) with PRIMARY KEY (id) + UNIQUE (company_id, code)
    const pkCheck = await client.query(`
      SELECT conname, pg_get_constraintdef(oid) AS def
      FROM pg_constraint
      WHERE conrelid = 'branches'::regclass AND contype = 'p';
    `);
    const currentPkDef = pkCheck.rows[0]?.def || '';
    if (!currentPkDef.includes('(id)')) {
      if (pkCheck.rows[0]?.conname) {
        await client.query(`ALTER TABLE branches DROP CONSTRAINT "${pkCheck.rows[0].conname}";`);
      }
      await client.query(`ALTER TABLE branches ADD CONSTRAINT branches_pkey PRIMARY KEY (id);`);
      console.log('✓ Switched branches PRIMARY KEY to (id)');
    } else {
      console.log('✓ branches PRIMARY KEY is already (id)');
    }

    // Ensure UNIQUE (company_id, code)
    const uqCheck = await client.query(`
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'branches'::regclass AND conname = 'branches_company_code_key';
    `);
    if (uqCheck.rows.length === 0) {
      await client.query(`ALTER TABLE branches ADD CONSTRAINT branches_company_code_key UNIQUE (company_id, code);`);
      console.log('✓ Added UNIQUE (company_id, code) constraint on branches');
    } else {
      console.log('✓ UNIQUE (company_id, code) constraint already exists on branches');
    }

    // 5. Update branch_geofence_settings unique constraint to (company_id, branch_code, mode)
    await client.query(`UPDATE branch_geofence_settings SET company_id = 1 WHERE company_id IS NULL;`);
    await client.query(`
      ALTER TABLE branch_geofence_settings
      DROP CONSTRAINT IF EXISTS branch_geofence_settings_branch_code_mode_key;
    `);
    const bgsUqCheck = await client.query(`
      SELECT conname
      FROM pg_constraint
      WHERE conrelid = 'branch_geofence_settings'::regclass AND conname = 'branch_geofence_settings_company_code_mode_key';
    `);
    if (bgsUqCheck.rows.length === 0) {
      await client.query(`
        ALTER TABLE branch_geofence_settings
        ADD CONSTRAINT branch_geofence_settings_company_code_mode_key UNIQUE (company_id, branch_code, mode);
      `);
      console.log('✓ Added UNIQUE (company_id, branch_code, mode) on branch_geofence_settings');
    } else {
      console.log('✓ UNIQUE (company_id, branch_code, mode) already exists on branch_geofence_settings');
    }

    // 6. Restore Rayhar Travels' original HQ branch from backup (without touching World Currency's HQ)
    const rayharHq = await client.query(`
      INSERT INTO branches (code, branch, name, location, operating_zone, latitude, longitude, radius, company_id, status)
      VALUES (
        'HQ',
        'Rayhar HQ',
        'Rayhar HQ',
        'Rayhar Travel Sdn Bhd, Jalan Dato Omar, Taman Jakar, Chukai, Kemaman District, Terengganu, 24000, Malaysia',
        'ZONE_A',
        4.2247769,
        103.4197233,
        55,
        1,
        'active'
      )
      ON CONFLICT (company_id, code) DO NOTHING
      RETURNING *;
    `);
    if (rayharHq.rows.length > 0) {
      console.log(`✓ Restored Rayhar Travels HQ (id=${rayharHq.rows[0].id})`);
    } else {
      console.log('✓ Rayhar Travels HQ already exists');
    }

    // Ensure baseline normal geofence setting exists for Rayhar HQ (company_id = 1)
    await client.query(`
      INSERT INTO branch_geofence_settings (branch_code, company_id, mode, radius_meter, is_active)
      VALUES ('HQ', 1, 'normal', 55, TRUE)
      ON CONFLICT (company_id, branch_code, mode) DO UPDATE SET radius_meter = EXCLUDED.radius_meter, is_active = TRUE;
    `);

    // Ensure baseline normal geofence setting exists for World Currency HQ (company_id = 3)
    const wcHq = await client.query(`SELECT radius FROM branches WHERE company_id = 3 AND UPPER(code) = 'HQ' LIMIT 1;`);
    if (wcHq.rows.length > 0) {
      await client.query(`
        INSERT INTO branch_geofence_settings (branch_code, company_id, mode, radius_meter, is_active)
        VALUES ('HQ', 3, 'normal', $1, TRUE)
        ON CONFLICT (company_id, branch_code, mode) DO NOTHING;
      `, [wcHq.rows[0].radius || 50]);
    }
    console.log('✓ Synchronized baseline geofence settings for HQ branches');

    await client.query('COMMIT');

    // Summary check
    const hqs = await client.query(`SELECT id, code, name, company_id, operating_zone, latitude, longitude, radius, status FROM branches WHERE UPPER(code) = 'HQ' ORDER BY company_id;`);
    console.log('\n=== HQ BRANCHES AFTER MIGRATION ===');
    console.table(hqs.rows);
    console.log('--- Migration Complete! ---');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('Migration Error:', err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

runMigration();
