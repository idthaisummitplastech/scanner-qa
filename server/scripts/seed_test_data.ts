import { pool } from '../src/db';

async function seedData() {
  try {
    // 1. Insert sample video record for folder 1 if not exists
    const check = await pool.query(`SELECT id FROM folder_videos WHERE folder_id = 1 LIMIT 1`);
    if (check.rows.length === 0) {
      await pool.query(`
        INSERT INTO folder_videos (folder_id, barcode, filename, original_name, file_size, mime_type)
        VALUES (1, 'QG-BUMPER-9942', '1789619500_1234_sop_pemeriksaan_bumper.mp4', 'SOP_Pemeriksaan_Bumper_Visual.mp4', 65536, 'video/mp4')
      `);
      console.log('Sample video registered for folder 1.');
    }

    // 2. Create another folder: QG-DOOR-3301
    const check2 = await pool.query(`SELECT id FROM barcode_folders WHERE barcode = 'QG-DOOR-3301' LIMIT 1`);
    if (check2.rows.length === 0) {
      await pool.query(`
        INSERT INTO barcode_folders (barcode, part_name, description, folder_path)
        VALUES ('QG-DOOR-3301', 'Door Outer Panel Assembly LH', 'Instruksi pengecekan seal hemming dan kelurusan lis krom', 'uploads/QG-DOOR-3301')
      `);
      console.log('Sample folder QG-DOOR-3301 created.');
    }

    // 3. Insert diverse scan logs from different computers for multi-sheet export verification
    const logCheck = await pool.query(`SELECT COUNT(*) FROM scan_logs`);
    if (parseInt(logCheck.rows[0].count, 10) < 5) {
      await pool.query(`
        INSERT INTO scan_logs (computer_code, computer_name, barcode, folder_id, status, videos_count, ip_address, created_at)
        VALUES 
          ('PC-LINE-01', 'QGate Station - Line 1 Finishing', 'QG-BUMPER-9942', 1, 'MATCH', 1, '127.0.0.1', NOW() - INTERVAL '2 hours'),
          ('PC-LINE-01', 'QGate Station - Line 1 Finishing', 'QG-BUMPER-9942', 1, 'MATCH', 1, '127.0.0.1', NOW() - INTERVAL '1 hour'),
          ('PC-LINE-01', 'QGate Station - Line 1 Finishing', 'PART-UNKNOWN-X', NULL, 'NOT_FOUND', 0, '127.0.0.1', NOW() - INTERVAL '30 minutes'),
          ('PC-LINE-02', 'QGate Station - Line 2 Assembly', 'QG-DOOR-3301', 2, 'MATCH', 0, '192.168.1.102', NOW() - INTERVAL '3 hours'),
          ('PC-LINE-02', 'QGate Station - Line 2 Assembly', 'PART-DEFECT-99', NULL, 'NOT_FOUND', 0, '192.168.1.102', NOW() - INTERVAL '45 minutes'),
          ('PC-PACKING-01', 'QGate Station - Final Packing', 'QG-BUMPER-9942', 1, 'MATCH', 1, '192.168.1.205', NOW() - INTERVAL '10 minutes')
      `);
      console.log('Sample scan logs inserted across 3 workstations.');
    }

    console.log('Test data seeding complete!');
    await pool.end();
  } catch (err) {
    console.error('Seeding error:', err);
    process.exit(1);
  }
}

seedData();
